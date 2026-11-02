"""Tests SQL — « Mon CV » (migration 165) : les lignes du CV, leur fiche et la proposition du
modèle, la préparation d'un entretien, les réponses préparées, et la file `cv_sheet`.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_cv_prep_db.py -q

Deux comptes, sous les rôles et les claims que pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL
(jamais la prod). Le CV est fictif.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_anon, as_owner, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = SQL / "migrations/165_cv_prep.sql"
ROLLBACK = SQL / "rollback/165_cv_prep_down.sql"
# Les migrations qui dépendent de la 165 se retirent avant elle (ordre inverse).
LATER_ROLLBACKS = [SQL / "rollback/198_cv_discussion_down.sql"]

# Ce que fait l'app (app/src/lib/cv/db.ts) : la personne écrit ses lignes sous son jeton.
ADD = "insert into public.cv_line (position, kind, section, text) values (%s, %s, %s, %s) returning id"
REQUEST = "select public.cv_sheet_request(%s::uuid[])::text"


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
    cur.execute("select to_regclass('public.cv_line') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("migration 165 non appliquée à cette base")
    return cur


@pytest.fixture
def people(cur) -> tuple[str, str]:
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def add(
    cur, text: str, *, kind: str = "experience", position: int = 0, section: str = "Expérience"
) -> str:
    cur.execute(ADD, (position, kind, section, text))
    return str(cur.fetchone()[0])


def application_of(cur, user_id: str) -> str:
    """Une candidature du compte, sur une offre du catalogue (comme le Pipeline)."""
    as_admin(cur)
    cur.execute(
        "insert into public.opportunity (space, kind, title, company, url, dedupe_hash) "
        "values ('internship', 'internship', 'Quant Trader Intern', 'Nordlys Capital', "
        "'https://example.org/' || gen_random_uuid(), gen_random_uuid()::text) returning id"
    )
    opp = cur.fetchone()[0]
    cur.execute(
        "insert into public.application (opportunity_id, user_id, status) values (%s, %s, 'interview') "
        "returning id",
        (opp, user_id),
    )
    return str(cur.fetchone()[0])


# --- les lignes du CV -------------------------------------------------------------------


def test_chacun_ne_voit_et_ne_touche_que_ses_lignes(db, cur, people):
    alice, bob = people
    as_user(cur, alice)
    mine = add(cur, "Analyste de données, Atelier Rhône, Lyon — 2025")
    as_user(cur, bob)
    add(cur, "Stage de recherche, Laboratoire Vega — 2024")
    cur.execute("select text from public.cv_line")
    assert cur.fetchall() == [("Stage de recherche, Laboratoire Vega — 2024",)]
    cur.execute("update public.cv_line set text = 'x' where id = %s", (mine,))
    assert cur.rowcount == 0
    cur.execute("delete from public.cv_line where id = %s", (mine,))
    assert cur.rowcount == 0
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(
                "insert into public.cv_line (user_id, position, kind, text) values (%s, 0, 'project', 'x')",
                (alice,),
            ),
        ),
        # Le compte ne choisit jamais l'auteur d'une ligne : `user_id` vient de sa session.
        why="permission denied",
    )
    as_anon(cur)
    refused(
        db,
        lambda c: (as_anon(c), c.execute("select * from public.cv_line")),
        why="permission denied",
    )


def test_la_fiche_est_a_la_personne_la_proposition_au_worker(db, cur, people):
    alice, _ = people
    as_user(cur, alice)
    line = add(cur, "Projet : moteur de recherche d'articles, 1 200 utilisateurs")
    sheet = {"notes": {"text": "Écrit avec deux camarades.", "at": "2026-10-19T10:00:00Z"}}
    cur.execute("update public.cv_line set sheet = %s where id = %s", (json.dumps(sheet), line))
    assert cur.rowcount == 1
    # La personne n'écrit jamais une proposition à la place du modèle…
    for column in ("proposal", "proposal_at", "requested_at", "proposal_error"):
        refused(
            db,
            lambda c, column=column: (
                as_user(c, alice),
                c.execute(f"update public.cv_line set {column} = null where id = %s", (line,)),
            ),
            why="permission denied",
        )
    # … et le worker n'écrit que la proposition, jamais le texte ni la fiche de la personne.
    as_service(cur)
    cur.execute(
        "update public.cv_line set proposal = %s, proposal_at = now(), proposal_model = 'm', "
        "requested_at = null where id = %s",
        (json.dumps({"story": {}}), line),
    )
    assert cur.rowcount == 1
    for column, value in (("text", "'x'"), ("sheet", "'{}'::jsonb")):
        refused(
            db,
            lambda c, column=column, value=value: (
                as_service(c),
                c.execute(f"update public.cv_line set {column} = {value} where id = %s", (line,)),
            ),
            why="permission denied",
        )


def test_une_puce_ne_se_range_que_sous_une_ligne_du_meme_compte(db, cur, people):
    alice, bob = people
    as_user(cur, alice)
    hers = add(cur, "Assistante de cours, Université du Léman")
    as_user(cur, bob)
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(
                "insert into public.cv_line (position, kind, parent_id, text) values (1, 'bullet', %s, 'x')",
                (hers,),
            ),
        ),
        why="cv_line_parent",
    )
    entry = add(cur, "Projet personnel : simulateur de files d'attente", kind="project")
    cur.execute(
        "insert into public.cv_line (position, kind, parent_id, text) values (1, 'bullet', %s, 'Python') "
        "returning id",
        (entry,),
    )
    bullet = cur.fetchone()[0]
    # La ligne parente supprimée : la puce reste, détachée.
    cur.execute("delete from public.cv_line where id = %s", (entry,))
    cur.execute("select parent_id from public.cv_line where id = %s", (bullet,))
    assert cur.fetchone() == (None,)


def test_formes_refusees(db, cur, people):
    alice, _ = people
    bad = [
        (
            "insert into public.cv_line (position, kind, text) values (0, 'header', 'Alice')",
            "cv_line_kind_check",
        ),
        (
            "insert into public.cv_line (position, kind, text) values (0, 'project', '   ')",
            "cv_line_text_check",
        ),
        (
            "insert into public.cv_line (position, kind, text) values (0, 'project', repeat('x', 2001))",
            "cv_line_text_check",
        ),
        (
            "insert into public.cv_line (position, kind, text) values (-1, 'project', 'x')",
            "cv_line_position_check",
        ),
        (
            "insert into public.cv_line (position, kind, text, sheet) values (0, 'project', 'x', '[]')",
            "cv_line_sheet_check",
        ),
    ]
    for sql, why in bad:
        refused(db, lambda c, sql=sql: (as_user(c, alice), c.execute(sql)), why=why)


def test_trois_cents_lignes_au_plus(db, cur, people):
    alice, bob = people
    as_user(cur, alice)
    cur.execute(
        "insert into public.cv_line (position, kind, text) select g % 1000, 'bullet', 'puce ' || g "
        "from generate_series(1, 300) g"
    )
    refused(db, lambda c: (as_user(c, alice), add(c, "une de trop")), why="cv_line_cap")
    as_user(cur, bob)
    add(cur, "Bob n'est pas concerné")


# --- la file `cv_sheet` -----------------------------------------------------------------


def test_demander_une_fiche_ouvre_un_seul_job_au_bon_backend(cur, people):
    alice, _ = people
    as_user(cur, alice)
    a = add(cur, "Stage, Atelier Rhône")
    b = add(cur, "Projet : simulateur", kind="project", position=1)
    cur.execute(REQUEST, ([a],))
    job = cur.fetchone()[0]
    cur.execute(REQUEST, ([a, b],))
    assert cur.fetchone()[0] == job  # le job ouvert prend aussi la seconde ligne
    cur.execute("select count(*) from public.cv_line where requested_at is not null")
    assert cur.fetchone() == (2,)
    as_admin(cur)
    cur.execute("select kind, backend, status, payload from public.llm_job where id = %s", (job,))
    assert cur.fetchone() == ("cv_sheet", "sdk", "queued", {})

    as_owner(cur)
    mine = add(cur, "Projet du propriétaire")
    cur.execute(REQUEST, ([mine],))
    owner_job = cur.fetchone()[0]
    as_admin(cur)
    cur.execute("select backend, user_id::text from public.llm_job where id = %s", (owner_job,))
    assert cur.fetchone() == ("claude-cli", OWNER_ID)


def test_une_demande_efface_l_echec_precedent(cur, people):
    alice, _ = people
    as_user(cur, alice)
    line = add(cur, "Stage, Atelier Rhône")
    as_service(cur)
    cur.execute(
        "update public.cv_line set proposal_error = 'quota', proposal_retry_at = now() where id = %s",
        (line,),
    )
    as_user(cur, alice)
    cur.execute(REQUEST, ([line],))
    cur.execute(
        "select proposal_error, proposal_retry_at, requested_at is not null from public.cv_line"
    )
    assert cur.fetchone() == (None, None, True)


def test_on_ne_demande_que_ses_propres_lignes_et_pas_trop_a_la_fois(db, cur, people):
    alice, bob = people
    as_user(cur, alice)
    hers = add(cur, "Stage, Atelier Rhône")
    as_user(cur, bob)
    refused(db, lambda c: (as_user(c, bob), c.execute(REQUEST, ([hers],))), why="ligne")
    many = [add(cur, f"puce {i}", kind="bullet", position=i) for i in range(61)]
    refused(db, lambda c: (as_user(c, bob), c.execute(REQUEST, (many,))), why="60")
    refused(db, lambda c: (as_user(c, bob), c.execute(REQUEST, ([],))), why="60")
    refused(db, lambda c: (as_anon(c), c.execute(REQUEST, (many[:1],))), why="permission denied")
    # Une ligne retirée du CV n'est plus préparée par le modèle.
    as_user(cur, bob)
    cur.execute("update public.cv_line set retired_at = now() where id = %s", (many[0],))
    refused(db, lambda c: (as_user(c, bob), c.execute(REQUEST, (many[:1],))), why="ligne")


def test_la_file_generique_ne_connait_pas_ce_type(db, cur, people):
    alice, _ = people
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute("select public.llm_job_enqueue('cv_sheet', '{}'::jsonb)"),
        ),
        why="type de job inconnu",
    )
    import psycopg

    as_service(cur)
    with pytest.raises(psycopg.errors.CheckViolation):
        cur.execute(
            "insert into public.llm_job (user_id, kind, backend) values (%s, 'cv_sheet', 'none')",
            (alice,),
        )


def test_les_types_existants_restent_permis(cur, people):
    alice, _ = people
    as_admin(cur)
    cur.execute(
        "select pg_get_constraintdef(oid) from pg_constraint where conname = 'llm_job_kind_check'"
    )
    definition = cur.fetchone()[0]
    for kind in (
        "score",
        "rescore",
        "deadlines",
        "requirements",
        "apply_plan",
        "rerank",
        "capture_extract",
        "cv_sheet",
    ):
        assert f"'{kind}'" in definition


# --- préparer un entretien --------------------------------------------------------------


def test_une_preparation_par_candidature_du_compte(db, cur, people):
    alice, bob = people
    hers = application_of(cur, alice)
    his = application_of(cur, bob)
    as_user(cur, alice)
    line = add(cur, "Projet : simulateur de carnet d'ordres")
    cur.execute(
        "insert into public.cv_interview (application_id, pinned, questions) values (%s, %s, %s)",
        (hers, [line], json.dumps([{"id": "q1", "text": "Pourquoi cette équipe ?", "answer": ""}])),
    )
    # Bob ne lit ni ne touche la préparation d'Alice, et ne s'accroche pas à sa candidature.
    as_user(cur, bob)
    cur.execute("select count(*) from public.cv_interview")
    assert cur.fetchone() == (0,)
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute("insert into public.cv_interview (application_id) values (%s)", (hers,)),
        ),
        why="row-level security|duplicate key",
    )
    cur.execute("insert into public.cv_interview (application_id) values (%s)", (his,))
    # La candidature supprimée emporte sa préparation.
    as_admin(cur)
    cur.execute("delete from public.application where id = %s", (hers,))
    cur.execute("select count(*) from public.cv_interview where application_id = %s", (hers,))
    assert cur.fetchone() == (0,)


def test_la_preparation_d_une_candidature_d_un_autre_compte_est_refusee(db, cur, people):
    alice, bob = people
    hers = application_of(cur, alice)
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute("insert into public.cv_interview (application_id) values (%s)", (hers,)),
        ),
        why="row-level security",
    )


def test_reponses_preparees_par_compte(db, cur, people):
    alice, bob = people
    upsert = (
        "insert into public.cv_answer (question_key, answer) values (%s, %s) "
        "on conflict (user_id, question_key) do update set answer = excluded.answer"
    )
    as_user(cur, alice)
    cur.execute(upsert, ("behavioral.parle-moi-de-toi", "Je suis en troisième année…"))
    cur.execute(upsert, ("behavioral.parle-moi-de-toi", "Version courte."))
    as_user(cur, bob)
    cur.execute(upsert, ("behavioral.parle-moi-de-toi", "Réponse de Bob"))
    cur.execute("select answer from public.cv_answer")
    assert cur.fetchall() == [("Réponse de Bob",)]
    as_user(cur, alice)
    cur.execute("select answer from public.cv_answer")
    assert cur.fetchall() == [("Version courte.",)]
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute(upsert, ("Clé Invalide", "x"))),
        why="cv_answer_key_check",
    )


# --- retour arrière ---------------------------------------------------------------------


def test_retour_arriere_puis_migration_a_nouveau(cur, people):
    alice, _ = people
    as_user(cur, alice)
    line = add(cur, "Stage, Atelier Rhône")
    cur.execute(REQUEST, ([line],))
    as_admin(cur)
    for later in LATER_ROLLBACKS:
        cur.execute(later.read_text(encoding="utf-8"))
    cur.execute(ROLLBACK.read_text(encoding="utf-8"))
    cur.execute(
        "select to_regclass('public.cv_line') is null, to_regclass('public.cv_interview') is null"
    )
    assert cur.fetchone() == (True, True)
    cur.execute("select count(*) from public.llm_job where kind = 'cv_sheet'")
    assert cur.fetchone() == (0,)
    cur.execute(
        "select pg_get_constraintdef(oid) from pg_constraint where conname = 'llm_job_kind_check'"
    )
    definition = cur.fetchone()[0]
    assert "'cv_sheet'" not in definition and "'capture_extract'" in definition

    cur.execute(MIGRATION.read_text(encoding="utf-8"))
    cur.execute(MIGRATION.read_text(encoding="utf-8"))  # ré-exécutable
    as_user(cur, alice)
    again = add(cur, "Stage, Atelier Rhône")
    cur.execute(REQUEST, ([again],))
    assert cur.fetchone()[0]


# --- enregistrer un découpage -------------------------------------------------------------

SAVE = "select public.cv_split_save(%s::jsonb, %s::uuid[], %s::uuid[])"


def test_un_decoupage_s_enregistre_d_un_coup_puces_rangees(cur, people):
    alice, _ = people
    as_user(cur, alice)
    kept = add(cur, "Ancienne formulation", kind="project")
    gone = add(cur, "Ligne sans fiche", kind="project", position=1)
    old = add(cur, "Ligne avec fiche", kind="project", position=2)
    entry, bullet = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"
    lines = [
        {
            "id": entry,
            "new": True,
            "position": 0,
            "kind": "experience",
            "section": "Expérience",
            "text": "Atelier Rhône",
            "parent_id": "",
        },
        {
            "id": bullet,
            "new": True,
            "position": 1,
            "kind": "bullet",
            "section": "Expérience",
            "text": "Rapport automatisé",
            "parent_id": entry,
        },
        {
            "id": kept,
            "new": False,
            "position": 2,
            "kind": "project",
            "section": "Projets",
            "text": "Nouvelle formulation",
            "parent_id": "",
        },
    ]
    cur.execute(SAVE, (json.dumps(lines), [old], [gone]))
    cur.execute(
        "select text, position, parent_id::text, retired_at is not null from public.cv_line order by position, text"
    )
    assert cur.fetchall() == [
        ("Atelier Rhône", 0, None, False),
        ("Rapport automatisé", 1, entry, False),
        ("Ligne avec fiche", 2, None, True),
        ("Nouvelle formulation", 2, None, False),
    ]


def test_un_decoupage_ne_touche_jamais_les_lignes_d_un_autre(db, cur, people):
    alice, bob = people
    as_user(cur, alice)
    hers = add(cur, "Ligne d'Alice")
    as_user(cur, bob)
    cur.execute(SAVE, ("[]", [hers], [hers]))
    lines = [
        {
            "id": hers,
            "new": False,
            "position": 0,
            "kind": "project",
            "section": "",
            "text": "piratée",
            "parent_id": "",
        }
    ]
    cur.execute(SAVE, (json.dumps(lines), [], []))
    as_user(cur, alice)
    cur.execute("select text, retired_at from public.cv_line")
    assert cur.fetchall() == [("Ligne d'Alice", None)]
    refused(db, lambda c: (as_anon(c), c.execute(SAVE, ("[]", [], []))), why="permission denied")
