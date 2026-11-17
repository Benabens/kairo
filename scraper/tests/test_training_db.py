"""Tests SQL d'Entretiens v2 (migration 221) : l'espace d'une question posé par la base, les
passages d'entraînement, les fiches de veille et les ajouts de préparation, par compte.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_training_db.py -q

Les questions de ces tests sont INVENTÉES (formes calquées sur de vrais formats, jamais leurs
mots). Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os
from datetime import date, timedelta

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


def interview(cur, kind: str = "technical", company: str = "Acme Capital") -> str:
    cur.execute(
        "insert into public.interview (company, kind) values (%s, %s) returning id", (company, kind)
    )
    return str(cur.fetchone()[0])


def exercise(cur, interview_id: str, title: str, **cols) -> str:
    names = ["interview_id", "title", *cols]
    cur.execute(
        f"insert into public.interview_exercise ({', '.join(names)}) "
        f"values ({', '.join(['%s'] * len(names))}) returning id",
        (interview_id, title, *cols.values()),
    )
    return str(cur.fetchone()[0])


def space_of(cur, exercise_id: str) -> tuple[str, str]:
    cur.execute(
        "select space, space_by from public.interview_exercise where id = %s", (exercise_id,)
    )
    return cur.fetchone()


# --- A. L'espace d'une question ---------------------------------------------------------------


def test_la_regle_range_chaque_question_dans_un_seul_espace(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    oa = interview(cur, "online_test")
    oral = interview(cur, "technical")
    cases = {
        # Un test en ligne à coder (code de départ) : Code.
        exercise(
            cur,
            oa,
            "Group the ticks by minute",
            format="code",
            starter_code="def solve(rows):\n    pass",
        ): "code",
        # Implémentation puis explication orale : toujours du code.
        exercise(
            cur,
            oa,
            "Rolling median",
            format="Implémentation + explication",
            signature="def median(xs)",
            oral_prompt="Walk me through your solution.",
        ): "code",
        # Un format de code sans matériau saisi : Code.
        exercise(cur, oa, "Two queues", format="Débogage"): "code",
        # Une épreuve non codée d'un test en ligne (suites, estimation) : Technique.
        exercise(cur, oa, "Next term of the sequence", format="Suites numériques"): "technique",
        # Une question orale de concept : Technique.
        exercise(
            cur, oral, "What is a closure?", format="Question orale · JavaScript"
        ): "technique",
        # Lire du code à voix haute : Technique, même avec le code de l'énoncé.
        exercise(
            cur,
            oral,
            "What does this loop print?",
            format="Lecture de code",
            starter_code="for i in range(3): print(i)",
        ): "technique",
        # Se présenter, ses compétences, une situation vécue : Fit.
        exercise(
            cur, oral, "Could you introduce yourself?", format="Question orale · Introduction"
        ): "fit",
        exercise(cur, oral, "Walk me through your skill set", format="Question orale"): "fit",
        exercise(cur, oral, "Tell me about a time you disagreed with a teammate"): "fit",
        exercise(cur, oral, "Pourquoi ce poste ?"): "fit",
    }
    for exercise_id, want in cases.items():
        assert space_of(cur, exercise_id) == (want, "rule")
    # Un entretien comportemental : ses questions sans mot-clé vont au Fit.
    beh = interview(cur, "behavioral")
    assert space_of(cur, exercise(cur, beh, "Your last project, in two minutes"))[0] == "fit"


def test_la_personne_deplace_une_question_et_la_regle_ne_la_reprend_pas(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    q = exercise(cur, interview(cur), "What is a hash map?")
    assert space_of(cur, q) == ("technique", "rule")
    cur.execute(
        "update public.interview_exercise set space = 'code', space_by = 'person' where id = %s",
        (q,),
    )
    cur.execute(
        "update public.interview_exercise set title = 'Tell me about yourself' where id = %s", (q,)
    )
    assert space_of(cur, q) == ("code", "person")
    # Rendre la question à la règle la range de nouveau.
    cur.execute("update public.interview_exercise set space_by = 'rule' where id = %s", (q,))
    assert space_of(cur, q) == ("fit", "rule")
    # Poser un espace sans dire que c'est la personne : la règle garde la main.
    cur.execute("update public.interview_exercise set space = 'code' where id = %s", (q,))
    assert space_of(cur, q) == ("fit", "rule")


def test_le_type_d_un_entretien_change_et_ses_questions_rangees_par_la_regle_suivent(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    iv = interview(cur, "technical")
    by_rule = exercise(cur, iv, "Your last project, in two minutes")
    by_person = exercise(cur, iv, "Your favourite course")
    cur.execute(
        "update public.interview_exercise set space = 'technique', space_by = 'person' "
        "where id = %s",
        (by_person,),
    )
    cur.execute("update public.interview set kind = 'behavioral' where id = %s", (iv,))
    assert space_of(cur, by_rule) == ("fit", "rule")
    assert space_of(cur, by_person) == ("technique", "person")


def test_un_espace_inconnu_est_refuse(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    q = exercise(cur, interview(cur), "What is a hash map?")

    def bad(c):
        as_user(c, alice)
        c.execute(
            "update public.interview_exercise set space = 'quiz', space_by = 'person' "
            "where id = %s",
            (q,),
        )

    refused(db, bad, why="interview_exercise_space_check")


# --- B. Les passages ---------------------------------------------------------------------------

TODAY = date.today()


def passage(
    cur,
    *,
    exercise_id=None,
    real_key=None,
    grade=3,
    on=None,
    interval=3,
    stability=2.3,
    difficulty=2.1,
    elapsed=0,
):
    on = on or TODAY
    cur.execute(
        "insert into public.training_review (exercise_id, real_key, grade, reviewed_on, "
        "elapsed_days, stability, difficulty, interval_days, due_on, origin) "
        "values (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'mcp') returning id",
        (
            exercise_id,
            real_key,
            grade,
            on,
            elapsed,
            stability,
            difficulty,
            interval,
            on + timedelta(days=interval),
        ),
    )
    return str(cur.fetchone()[0])


def test_un_passage_s_ecrit_et_chacun_ne_voit_que_les_siens(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    q = exercise(cur, interview(cur), "What is a hash map?")
    passage(cur, exercise_id=q, on=TODAY - timedelta(days=3))
    passage(
        cur, exercise_id=q, grade=4, on=TODAY, elapsed=3, interval=9, stability=9.1, difficulty=1.9
    )
    passage(cur, real_key="lru-cache")
    cur.execute("select count(*), max(due_on) from public.training_review")
    assert cur.fetchone() == (3, TODAY + timedelta(days=9))
    as_user(cur, bob)
    cur.execute("select count(*) from public.training_review")
    assert cur.fetchone()[0] == 0
    cur.execute("delete from public.training_review")
    as_user(cur, alice)
    cur.execute("select count(*) from public.training_review")
    assert cur.fetchone()[0] == 3
    # Ni visiteur, ni worker.
    as_anon(cur)
    refused(
        db,
        lambda c: (as_anon(c), c.execute("select 1 from public.training_review")),
        why="permission denied",
    )
    refused(
        db,
        lambda c: (as_service(c), c.execute("select 1 from public.training_review")),
        why="permission denied",
    )


def test_un_passage_ne_se_modifie_pas_il_se_supprime(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    q = exercise(cur, interview(cur), "What is a hash map?")
    p = passage(cur, exercise_id=q)
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute("update public.training_review set grade = 4")),
        why="permission denied",
    )
    cur.execute("delete from public.training_review where id = %s", (p,))
    cur.execute("select count(*) from public.training_review")
    assert cur.fetchone()[0] == 0


def test_un_passage_vise_une_seule_question_de_son_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    q = exercise(cur, interview(cur), "What is a hash map?")
    refused(
        db,
        lambda c: (as_user(c, alice), passage(c, exercise_id=q, real_key="lru-cache")),
        why="training_review_one_target",
    )
    refused(db, lambda c: (as_user(c, alice), passage(c)), why="training_review_one_target")
    refused(
        db,
        lambda c: (as_user(c, bob), passage(c, exercise_id=q)),
        why="training_review_exercise_fkey",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), passage(c, real_key="LRU Cache")),
        why="training_review_real_key_check",
    )


def test_un_passage_est_coherent_et_dans_l_ordre_des_jours(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    q = exercise(cur, interview(cur), "What is a hash map?")

    def wrong_due(c):
        as_user(c, alice)
        c.execute(
            "insert into public.training_review (exercise_id, grade, reviewed_on, elapsed_days, "
            "stability, difficulty, interval_days, due_on) "
            "values (%s, 3, %s, 0, 2.3, 2.1, 3, %s)",
            (q, TODAY, TODAY + timedelta(days=5)),
        )

    refused(db, wrong_due, why="training_review_due")
    refused(
        db,
        lambda c: (as_user(c, alice), passage(c, exercise_id=q, grade=5)),
        why="training_review_grade_check",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), passage(c, exercise_id=q, interval=400)),
        why="training_review_interval_check",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), passage(c, exercise_id=q, on=TODAY + timedelta(days=3))),
        why="training_review_future",
    )
    passage(cur, exercise_id=q, on=TODAY)
    refused(
        db,
        lambda c: (as_user(c, alice), passage(c, exercise_id=q, on=TODAY - timedelta(days=1))),
        why="training_review_order",
    )
    # Le même jour, une deuxième fois : permis (rejouer une question dans la séance).
    passage(cur, exercise_id=q, on=TODAY, grade=4)


def test_supprimer_une_question_efface_ses_passages(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    q = exercise(cur, interview(cur), "What is a hash map?")
    passage(cur, exercise_id=q)
    cur.execute("delete from public.interview_exercise where id = %s", (q,))
    cur.execute("select count(*) from public.training_review")
    assert cur.fetchone()[0] == 0


# --- C. Les fiches de veille -------------------------------------------------------------------


def post(cur, summary="Les compétences les plus demandées : Python, Kubernetes.", **cols) -> str:
    names = ["summary", *cols]
    cur.execute(
        f"insert into public.skill_post ({', '.join(names)}) "
        f"values ({', '.join(['%s'] * len(names))}) returning id",
        (summary, *cols.values()),
    )
    return str(cur.fetchone()[0])


def test_une_fiche_de_veille_est_au_compte_et_ne_se_double_pas(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    post(
        cur,
        skills=["Python", "Kubernetes"],
        source_url="https://www.linkedin.com/posts/x-1",
        author="A. Martin",
    )
    post(cur, skills=["RAG"], import_key="ressources/Note.md#i13-01", origin="vault")
    refused(
        db,
        lambda c: (as_user(c, alice), post(c, source_url="https://www.linkedin.com/posts/x-1")),
        why="skill_post_source_one",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), post(c, import_key="ressources/Note.md#i13-01")),
        why="skill_post_import_one",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), post(c, source_url="http://insecure.example")),
        why="skill_post_source_url_check",
    )
    refused(
        db, lambda c: (as_user(c, alice), post(c, skills=["", "Go"])), why="skill_post_skills_check"
    )
    refused(
        db, lambda c: (as_user(c, alice), post(c, summary="  ")), why="skill_post_summary_check"
    )
    as_user(cur, bob)
    cur.execute("select count(*) from public.skill_post")
    assert cur.fetchone()[0] == 0
    # Le même post gardé par un autre compte : permis.
    post(cur, source_url="https://www.linkedin.com/posts/x-1")


# --- D. Les ajouts de préparation --------------------------------------------------------------


def entry(cur, **cols) -> str:
    row = {
        "company_key": "acme-capital",
        "company_name": "Acme Capital",
        "round_slug": "test-en-ligne",
        "round_title": "Test en ligne",
        "kind": "online_test",
        "summary": "Deux exercices en 90 minutes, d'après un candidat.",
        **cols,
    }
    cur.execute(
        f"insert into public.prep_entry ({', '.join(row)}) "
        f"values ({', '.join(['%s'] * len(row))}) returning id",
        tuple(row.values()),
    )
    return str(cur.fetchone()[0])


def test_un_ajout_de_preparation_n_est_verifie_qu_avec_une_source_datee(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    entry(cur)
    cur.execute("select reliability from public.prep_entry")
    assert cur.fetchone()[0] == "candidates"
    refused(
        db,
        lambda c: (as_user(c, alice), entry(c, round_slug="entretien", reliability="official")),
        why="prep_entry_official_sourced",
    )
    entry(
        cur,
        round_slug="entretien",
        round_title="Entretien technique",
        kind="technical",
        reliability="official",
        source_url="https://www.acme.example/careers/process",
        checked_on=TODAY,
        quote="Two technical interviews",
    )
    refused(db, lambda c: (as_user(c, alice), entry(c)), why="prep_entry_one")
    as_user(cur, bob)
    cur.execute("select count(*) from public.prep_entry")
    assert cur.fetchone()[0] == 0
