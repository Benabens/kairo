"""Tests SQL de la préparation des entretiens (migration 143) : le plan d'entraînement d'un
compte pour une entreprise du catalogue, ses choses à travailler, ses séances cochées, ses
essais sur les exercices inventés du catalogue, et le tour du catalogue qu'un entretien a passé.

Le catalogue (entreprises, tours, sources, exercices inventés) est PUBLIC et vit dans le dépôt
(app/src/lib/prep/) ; tout ce qui est ici est PRIVÉ : chaque compte ne lit et n'écrit que ses
lignes, ni visiteur ni worker n'y ont accès.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os

import pytest

from tests.pgtenancy import as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")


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
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def plan(cur, company: str = "acme-capital") -> str:
    cur.execute("insert into public.prep_plan (company_key) values (%s) returning id", (company,))
    return str(cur.fetchone()[0])


def item(
    cur, plan_id: str, text: str = "Deux exercices pandas par semaine", per_week: int = 2
) -> str:
    cur.execute(
        "insert into public.prep_plan_item (plan_id, text, per_week) "
        "values (%s, %s, %s) returning id",
        (plan_id, text, per_week),
    )
    return str(cur.fetchone()[0])


def test_mon_plan_et_mes_seances_sont_a_moi(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    p = plan(cur)
    i = item(cur, p)
    cur.execute(
        "insert into public.prep_session (item_id, done_on) values (%s, '2026-10-20')", (i,)
    )
    # Bob ne voit rien, n'ajoute rien au plan d'Alice, ne coche rien pour elle.
    as_user(cur, bob)
    for table in ("prep_plan", "prep_plan_item", "prep_session"):
        cur.execute(f"select count(*) from public.{table}")
        assert cur.fetchone() == (0,), table
    refused(db, lambda c: (as_user(c, bob), item(c, p)), why="prep_plan_item_plan_fkey")
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute("insert into public.prep_session (item_id) values (%s)", (i,)),
        ),
        why="prep_session_item_fkey",
    )
    # Le plan supprimé, ses lignes partent avec lui.
    as_user(cur, alice)
    cur.execute("delete from public.prep_plan where id = %s", (p,))
    cur.execute(
        "select (select count(*) from public.prep_plan_item) "
        "+ (select count(*) from public.prep_session)"
    )
    assert cur.fetchone() == (0,)


def test_un_plan_par_entreprise_et_par_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    plan(cur, "acme-capital")
    refused(
        db, lambda c: (as_user(c, alice), plan(c, "acme-capital")), why="prep_plan_one_per_company"
    )
    as_user(cur, bob)
    plan(cur, "acme-capital")  # chacun le sien
    refused(
        db,
        lambda c: (as_user(c, alice), plan(c, "Acme Capital")),
        why="prep_plan_company_key_check",
    )


def test_une_chose_a_travailler_a_un_texte_et_un_rythme_raisonnable(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    p = plan(cur)
    refused(
        db, lambda c: (as_user(c, alice), item(c, p, text="  ")), why="prep_plan_item_text_check"
    )
    refused(
        db,
        lambda c: (as_user(c, alice), item(c, p, per_week=30)),
        why="prep_plan_item_per_week_check",
    )


def test_un_entretien_designe_le_tour_qu_il_a_passe(db, people):
    """Le tour d'un entretien est une clé du catalogue public (« entreprise:tour ») ; c'est ce
    qui fait passer ce tour en « vérifié » POUR CE COMPTE seulement."""
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute("insert into public.interview (company) values ('Acme Capital') returning id")
    iv = cur.fetchone()[0]
    cur.execute(
        "update public.interview set prep_round_key = 'acme-capital:test-en-ligne' where id = %s",
        (iv,),
    )
    cur.execute(
        "insert into public.interview_exercise (interview_id, title) "
        "values (%s, 'Carnets') returning id",
        (iv,),
    )
    ex = cur.fetchone()[0]
    cur.execute("update public.interview_exercise set ready_at = now() where id = %s", (ex,))
    cur.execute(
        "select prep_round_key, (select ready_at is not null from public.interview_exercise) "
        "from public.interview"
    )
    assert cur.fetchone() == ("acme-capital:test-en-ligne", True)
    for bad in ("Acme:R1", "acme-capital", "acme-capital:", "acme capital:r1"):
        refused(
            db,
            lambda c, bad=bad: (
                as_user(c, alice),
                c.execute(
                    "update public.interview set prep_round_key = %s where id = %s", (bad, iv)
                ),
            ),
            why="interview_prep_round_key_check",
        )
    as_user(cur, bob)
    cur.execute("update public.interview set prep_round_key = null")
    assert cur.rowcount == 0


ATTEMPT = (
    "insert into public.prep_attempt "
    "(exercise_key, started_at, elapsed_seconds, code, status, passed, failed) "
    "values (%s, now() - interval '5 minutes', 300, 'x = 1', 'passed', 1, 0)"
)


def test_mes_essais_sur_un_exercice_du_catalogue_sont_a_moi(db, people):
    """Un exercice inventé du catalogue est public ; mes tests et mes essais dessus, non."""
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(
        "insert into public.prep_practice (exercise_key, tests) "
        "values ('ohlc-minute-bars', 'def test_a(): pass')"
    )
    for _ in range(55):
        cur.execute(ATTEMPT, ("ohlc-minute-bars",))
    cur.execute(ATTEMPT, ("rolling-vwap",))
    cur.execute("select exercise_key, count(*) from public.prep_attempt group by 1 order by 2")
    assert [n for _, n in cur.fetchall()] == [1, 50]
    as_user(cur, bob)
    cur.execute(
        "select (select count(*) from public.prep_practice) "
        "+ (select count(*) from public.prep_attempt)"
    )
    assert cur.fetchone() == (0,)
    # Bob a ses propres tests pour le même exercice.
    cur.execute(
        "insert into public.prep_practice (exercise_key, tests) "
        "values ('ohlc-minute-bars', 'def test_b(): pass')"
    )
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute(ATTEMPT, ("Pas Une Clé",))),
        why="prep_attempt_exercise_key_check",
    )
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute(
                "insert into public.prep_practice (exercise_key, tests) "
                "values ('ohlc-minute-bars', 'x')"
            ),
        ),
        why="prep_practice_pkey",
    )


def test_cent_plans_au_plus_par_compte(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(
        "insert into public.prep_plan (company_key) "
        "select 'acme-' || g from generate_series(1, 100) g"
    )
    refused(db, lambda c: (as_user(c, alice), plan(c, "globex")), why="prep_plan_cap")


def variant(cur, source: str, title: str = "Barres de cinq minutes") -> str:
    cur.execute(
        "insert into public.practice_variant "
        "(source_exercise_id, title, statement, signature, example_tests, model) "
        "values (%s, %s, 'Agréger des transactions.', 'bars(t)', "
        "'def test_a():\\n    assert True', 'claude') "
        "returning id",
        (source, title),
    )
    return str(cur.fetchone()[0])


def test_mes_exercices_inventes_sur_le_modele_des_miens_restent_a_moi(db, people):
    """Une variante inventée d'après MON exercice est privée : jamais visible d'un autre
    compte, jamais rattachée à l'exercice d'un autre, et elle part avec son exercice source."""
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute("insert into public.interview (company) values ('Acme Capital') returning id")
    iv = cur.fetchone()[0]
    cur.execute(
        "insert into public.interview_exercise (interview_id, title) "
        "values (%s, 'Carnets') returning id",
        (iv,),
    )
    ex = str(cur.fetchone()[0])
    variant(cur, ex)
    as_user(cur, bob)
    cur.execute("select count(*) from public.practice_variant")
    assert cur.fetchone() == (0,)
    refused(db, lambda c: (as_user(c, bob), variant(c, ex)), why="practice_variant_source_fkey")
    as_user(cur, alice)
    refused(
        db,
        lambda c: (as_user(c, alice), variant(c, ex, title=" ")),
        why="practice_variant_title_check",
    )
    cur.execute("delete from public.interview_exercise where id = %s", (ex,))
    cur.execute("select count(*) from public.practice_variant")
    assert cur.fetchone() == (0,)


TABLES = (
    "prep_plan",
    "prep_plan_item",
    "prep_session",
    "prep_practice",
    "prep_attempt",
    "practice_variant",
)


def test_ni_visiteur_ni_worker(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    plan(cur)
    for become in (as_anon, as_service):
        for table in TABLES:
            refused(
                db,
                lambda c, become=become, table=table: (
                    become(c),
                    c.execute(f"select 1 from public.{table}"),
                ),
                why="permission denied",
            )
