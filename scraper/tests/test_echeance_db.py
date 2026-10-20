"""Tests SQL des échéances (migration 160) : ce que la personne doit faire, ou à quoi elle doit
être, et quand — entretiens, tests en ligne, dates limites, relances qu'elle a programmées.

Une table par compte : chacun n'y lit et n'y écrit que ses lignes ; un visiteur sans session
n'y a pas accès ; un worker (service_role, suivi des e-mails) y écrit pour un compte. Une
échéance rattachée l'est à une candidature DU MÊME compte. Le « quand » est cohérent (précise,
au jour, approximative, sans date). Une clé d'origine (`event:…`, `email:…`) n'entre qu'une
fois par compte. Les étapes datées à venir de la timeline sont reprises une fois.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
Les entreprises et les textes sont fictifs.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from tests.pgtenancy import as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = SQL / "migrations/160_echeance.sql"
ROLLBACK = SQL / "rollback/160_echeance_down.sql"

# Ce que fait l'app (app/src/lib/agenda/db.ts).
ADD = (
    "insert into public.echeance (kind, title, company, timing, precision, due_day, due_at) "
    "values (%s, %s, %s, %s, %s, %s, %s) returning id"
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
def people(db) -> tuple[str, str]:
    cur = db.cursor()
    as_admin(cur)
    cur.execute("select to_regclass('public.echeance') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("migration 160 non appliquée à cette base")
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def add(cur, **kw) -> str:
    row = {
        "kind": "interview",
        "title": "Entretien Teams",
        "company": "Nordlys Capital",
        "timing": "at",
        "precision": "time",
        "due_day": "2026-10-20",
        "due_at": "2026-10-20T11:00:00Z",
        **kw,
    }
    cur.execute(
        ADD,
        (
            row["kind"],
            row["title"],
            row["company"],
            row["timing"],
            row["precision"],
            row["due_day"],
            row["due_at"],
        ),
    )
    return cur.fetchone()[0]


def application_of(cur, user_id: str, company: str = "Nordlys Capital") -> str:
    """Une offre du catalogue et la candidature du compte (posées comme le ferait l'app)."""
    as_admin(cur)
    cur.execute(
        "insert into public.opportunity (dedupe_hash, space, kind, title, company, source) "
        "values ('echeance-' || gen_random_uuid(), 'internship', 'internship', 'Stage quant', "
        "%s, 'custom:test') returning id",
        (company,),
    )
    opp = cur.fetchone()[0]
    cur.execute(
        "insert into public.application (user_id, opportunity_id, status) "
        "values (%s, %s, 'applied') returning id",
        (user_id, opp),
    )
    return cur.fetchone()[0]


# --- chacun chez soi --------------------------------------------------------------------


def test_chacun_ne_voit_et_ne_touche_que_ses_echeances(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    mine = add(cur)
    as_user(cur, bob)
    add(cur, title="HackerRank C++", kind="test", timing="before")
    cur.execute("select title from public.echeance")
    assert cur.fetchall() == [("HackerRank C++",)]
    cur.execute("update public.echeance set done_at = now() where id = %s", (mine,))
    assert cur.rowcount == 0
    cur.execute("delete from public.echeance where id = %s", (mine,))
    assert cur.rowcount == 0
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(
                "insert into public.echeance (user_id, kind, title, precision) "
                "values (%s, 'autre', 'x', 'none')",
                (alice,),
            ),
        ),
        why="row-level security",
    )
    as_user(cur, alice)
    cur.execute("select count(*) from public.echeance")
    assert cur.fetchone() == (1,)


def test_un_visiteur_sans_session_ne_lit_rien(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    add(cur)
    refused(
        db,
        lambda c: (as_anon(c), c.execute("select count(*) from public.echeance")),
        why="permission denied",
    )


def test_le_worker_ecrit_pour_un_compte_et_une_cle_dorigine_nentre_quune_fois(db, people):
    alice, bob = people
    cur = db.cursor()
    as_service(cur)
    write = (
        "insert into public.echeance (user_id, kind, title, company, timing, precision, "
        "due_day, source, source_key, quote) values (%s, 'test', 'CodeSignal', 'Nordlys Capital', "
        "'before', 'day', '2026-11-18', 'email', %s, 'à compléter avant le 18/11') "
        "on conflict (user_id, source_key) do nothing"
    )
    cur.execute(write, (alice, "email:msg-1"))
    cur.execute(write, (alice, "email:msg-1"))
    cur.execute(write, (bob, "email:msg-1"))
    as_user(cur, alice)
    cur.execute("select source, source_key, quote from public.echeance")
    assert cur.fetchall() == [("email", "email:msg-1", "à compléter avant le 18/11")]


# --- forme --------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("columns", "values", "why"),
    [
        ("kind, title, precision", "'reunion', 'x', 'none'", "echeance_kind_check"),
        ("kind, title, precision", "'autre', '   ', 'none'", "echeance_title_check"),
        ("kind, title, precision", "'autre', repeat('x', 201), 'none'", "echeance_title_check"),
        # Le « quand » : rien sans date, un jour au jour, un jour ET une heure en précis.
        (
            "kind, title, precision, due_day",
            "'autre', 'x', 'none', '2026-10-20'",
            "echeance_when_check",
        ),
        ("kind, title, precision", "'autre', 'x', 'day'", "echeance_when_check"),
        (
            "kind, title, precision, due_day",
            "'autre', 'x', 'time', '2026-10-20'",
            "echeance_when_check",
        ),
        ("kind, title, precision", "'autre', 'x', 'approx'", "echeance_when_check"),
        (
            "kind, title, precision, duration_min",
            "'test', 'x', 'none', 0",
            "echeance_duration_check",
        ),
        (
            "kind, title, precision, link",
            "'autre', 'x', 'none', 'javascript:alert(1)'",
            "echeance_link_check",
        ),
        (
            "kind, title, precision, note",
            "'autre', 'x', 'none', repeat('x', 501)",
            "echeance_note_check",
        ),
        (
            "kind, title, precision, quote",
            "'autre', 'x', 'none', repeat('x', 501)",
            "echeance_quote_check",
        ),
        (
            "kind, title, precision, source",
            "'autre', 'x', 'none', 'gmail'",
            "echeance_source_check",
        ),
        (
            "kind, title, precision, source_key",
            "'autre', 'x', 'none', 'Event:1 2'",
            "echeance_source_key_check",
        ),
        (
            "kind, title, precision, timing",
            "'autre', 'x', 'none', 'during'",
            "echeance_timing_check",
        ),
    ],
)
def test_formes_refusees(db, people, columns, values, why):
    alice, _ = people
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute(f"insert into public.echeance ({columns}) values ({values})"),
        ),
        why=why,
    )


def test_les_quatre_quand_admis(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    add(cur, precision="time")
    add(cur, precision="day", due_at=None)
    add(cur, precision="approx", due_at=None)  # « ~ven 30/10 »
    add(cur, precision="approx")  # « jeudi ~11h50 »
    add(cur, precision="none", due_day=None, due_at=None)
    cur.execute("select count(*) from public.echeance")
    assert cur.fetchone() == (5,)


# --- rattachement -------------------------------------------------------------------------


def test_rattachee_seulement_a_une_candidature_du_meme_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    hers = application_of(cur, alice)
    his = application_of(cur, bob)
    as_user(cur, alice)
    eid = add(cur)
    cur.execute("update public.echeance set application_id = %s where id = %s", (hers, eid))
    assert cur.rowcount == 1
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute("update public.echeance set application_id = %s where id = %s", (his, eid)),
        ),
        why="echeance_application_owner",
    )


def test_la_candidature_supprimee_lecheance_reste(db, people):
    alice, _ = people
    cur = db.cursor()
    app = application_of(cur, alice)
    as_user(cur, alice)
    eid = add(cur)
    cur.execute("update public.echeance set application_id = %s where id = %s", (app, eid))
    as_admin(cur)
    cur.execute("delete from public.application where id = %s", (app,))
    as_user(cur, alice)
    cur.execute("select application_id, company from public.echeance where id = %s", (eid,))
    assert cur.fetchone() == (None, "Nordlys Capital")


def test_cocher_fait_et_date_de_modification(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    eid = add(cur)
    cur.execute("select updated_at from public.echeance where id = %s", (eid,))
    before = cur.fetchone()[0]
    cur.execute("update public.echeance set done_at = now() where id = %s", (eid,))
    cur.execute(
        "select done_at is not null, updated_at >= %s from public.echeance where id = %s",
        (before, eid),
    )
    assert cur.fetchone() == (True, True)


def test_deux_mille_echeances_au_plus_par_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "insert into public.echeance (user_id, kind, title, precision) "
        "select %s, 'autre', 'x' || g, 'none' from generate_series(1, 2000) g",
        (alice,),
    )
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute(
                "insert into public.echeance (kind, title, precision) values ('autre', 'y', 'none')"
            ),
        ),
        why="echeance_cap",
    )
    as_user(cur, bob)
    add(cur)


# --- reprise des étapes datées à venir ------------------------------------------------------


def test_la_reprise_des_etapes_datees_a_venir_ne_prend_que_le_futur_et_une_fois(db, people):
    alice, bob = people
    cur = db.cursor()
    app = application_of(cur, alice, company="Fjord Trading")
    other = application_of(cur, bob, company="Nordlys Capital")
    as_admin(cur)
    steps = [
        (app, "oa", "now() - interval '2 days'", "now() + interval '3 days'"),  # test à rendre
        (app, "tech_interview", "now() + interval '5 days'", "null"),  # entretien fixé
        (app, "tech_interview", "now() - interval '9 days'", "null"),  # passé : pas repris
        (app, "oa", "now() - interval '20 days'", "now() - interval '10 days'"),  # échu
        (app, "sent", "now() + interval '1 day'", "null"),  # pas un rendez-vous
        (app, "phone_screen", "now() + interval '6 days'", "null"),  # lue dans un e-mail : pas ici
        (other, "final_round", "now() + interval '2 days'", "null"),
    ]
    for a, step, occurred, due in steps:
        source = "email" if step == "phone_screen" else "manual"
        cur.execute(
            "insert into public.application_event "
            "(user_id, application_id, step, occurred_at, due_at, link, source) "
            f"select user_id, id, %s, {occurred}, {due}, 'https://example.org/test', %s "
            f"from public.application where id = %s",
            (step, source, a),
        )
    cur.execute(MIGRATION.read_text())
    cur.execute(MIGRATION.read_text())  # rejouable : rien en double
    as_user(cur, alice)
    cur.execute(
        "select kind, title, company, timing, precision, source, link, application_id = %s "
        "from public.echeance order by kind",
        (app,),
    )
    assert cur.fetchall() == [
        (
            "interview",
            "Entretien technique",
            "Fjord Trading",
            "at",
            "day",
            "manual",
            "https://example.org/test",
            True,
        ),
        (
            "test",
            "Test en ligne",
            "Fjord Trading",
            "before",
            "day",
            "manual",
            "https://example.org/test",
            True,
        ),
    ]
    as_user(cur, bob)
    cur.execute("select title from public.echeance")
    assert cur.fetchall() == [("Dernier tour",)]


def test_la_reprise_saute_un_rendez_vous_deja_ecrit_par_le_suivi_des_emails(db, people):
    alice, _ = people
    cur = db.cursor()
    app = application_of(cur, alice)
    as_admin(cur)
    cur.execute(
        "insert into public.application_event (user_id, application_id, step, occurred_at) "
        "select user_id, id, 'tech_interview', now() + interval '4 days' "
        "from public.application where id = %s",
        (app,),
    )
    # Ce qu'écrit mailsync pour le même e-mail : sa clé, le même jour.
    as_service(cur)
    cur.execute(
        "insert into public.echeance (user_id, kind, title, company, application_id, timing, "
        "precision, due_day, source, source_key) values (%s, 'interview', 'Entretien technique', "
        "'Nordlys Capital', %s, 'at', 'day', "
        "((now() + interval '4 days') at time zone 'Europe/Zurich')::date, 'email', 'email:abc')",
        (alice, app),
    )
    as_admin(cur)
    cur.execute(MIGRATION.read_text())
    as_user(cur, alice)
    cur.execute("select source_key from public.echeance")
    assert cur.fetchall() == [("email:abc",)]


def test_retour_arriere(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    add(cur)
    as_admin(cur)
    cur.execute(ROLLBACK.read_text())
    cur.execute("select to_regclass('public.echeance')")
    assert cur.fetchone() == (None,)
