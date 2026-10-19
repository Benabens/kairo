"""Tests SQL des Entretiens (migration 132) : historique des entretiens et tests passés, leurs
exercices, captures, réponses, ressources, et les essais du mode « S'entraîner ».

Tout est PRIVÉ : chaque compte ne lit et n'écrit que ses lignes ; ni un visiteur sans session
ni un worker (service_role) n'y ont accès — l'import passe par une vraie session du compte.
Une ligne enfant (exercice, capture…) appartient au compte de son entretien, la base le tient ;
une candidature rattachée est forcément une candidature du même compte.

Les exercices de ces tests sont INVENTÉS (aucun énoncé d'entreprise réel ici).
Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os
import uuid
from datetime import date

import pytest

from tests.pgtenancy import add_offer, as_admin, as_anon, as_service, as_user, make_user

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


def interview(cur, company: str = "Acme Capital", **cols) -> str:
    cols = {"company": company, **cols}
    names = ", ".join(cols)
    marks = ", ".join(["%s"] * len(cols))
    cur.execute(
        f"insert into public.interview ({names}) values ({marks}) returning id",
        tuple(cols.values()),
    )
    return str(cur.fetchone()[0])


def companies(cur) -> list[str]:
    cur.execute("select company from public.interview order by held_on desc, company")
    return [r[0] for r in cur.fetchall()]


def test_chacun_ses_entretiens(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    interview(
        cur, "Acme Capital", kind="online_test", held_on=date(2026, 10, 1), platform="CodeArena"
    )
    as_user(cur, bob)
    interview(cur, "Globex Markets")
    assert companies(cur) == ["Globex Markets"]
    cur.execute("update public.interview set notes = 'vu'")
    assert cur.rowcount == 1  # le sien seulement
    cur.execute("delete from public.interview")
    assert cur.rowcount == 1
    as_user(cur, alice)
    assert companies(cur) == ["Acme Capital"]
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute("insert into public.interview (user_id, company) values (%s, 'X')", (alice,)),
        ),
        why="row-level security",
    )


TABLES = (
    "interview",
    "interview_exercise",
    "interview_answer",
    "interview_resource",
    "interview_file",
    "interview_attempt",
)


def test_ni_visiteur_ni_worker(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    interview(cur)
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


def application(cur, user_id: str, company: str = "Acme Capital") -> str:
    as_admin(cur)
    opp = add_offer(cur, "Quant Researcher Intern", company)
    cur.execute(
        "insert into public.application (opportunity_id, user_id, status) "
        "values (%s, %s, 'applied') returning id",
        (opp, user_id),
    )
    return str(cur.fetchone()[0])


def test_une_candidature_rattachee_est_du_meme_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    hers = application(cur, alice)
    as_user(cur, alice)
    mine = interview(cur, application_id=hers)
    # Bob connaît l'identifiant de la candidature d'Alice : il ne s'y rattache pas.
    refused(
        db,
        lambda c: (as_user(c, bob), interview(c, application_id=hers)),
        why="interview_application_owner",
    )
    as_user(cur, bob)
    other = interview(cur)
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(
                "update public.interview set application_id = %s where id = %s", (hers, other)
            ),
        ),
        why="interview_application_owner",
    )
    # La candidature supprimée, l'entretien reste, détaché.
    as_user(cur, alice)
    cur.execute("delete from public.application where id = %s", (hers,))
    cur.execute("select application_id from public.interview where id = %s", (mine,))
    assert cur.fetchone() == (None,)


def exercise(cur, interview_id: str, title: str = "Fusionner deux carnets d'ordres", **cols) -> str:
    cols = {"interview_id": interview_id, "title": title, **cols}
    names = ", ".join(cols)
    marks = ", ".join(["%s"] * len(cols))
    cur.execute(
        f"insert into public.interview_exercise ({names}) values ({marks}) returning id",
        tuple(cols.values()),
    )
    return str(cur.fetchone()[0])


def test_un_exercice_appartient_au_compte_de_son_entretien(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    hers = interview(cur)
    exercise(
        cur,
        hers,
        difficulty="medium",
        format="Implémentation",
        signature="merge_books(bids: list, asks: list) -> list",
        statement="Fusionner deux carnets triés.",
        rules=["Garder l'ordre de prix.", "Pas de doublon."],
        pitfalls=["Les quantités nulles disparaissent."],
        to_practice=["Carnets vides."],
        starter_code="def merge_books(bids, asks):\n    pass\n",
        time_limit_minutes=20,
    )
    # Bob ne pose pas d'exercice dans l'entretien d'Alice, et ne voit pas les siens.
    refused(
        db, lambda c: (as_user(c, bob), exercise(c, hers)), why="interview_exercise_interview_fkey"
    )
    as_user(cur, bob)
    cur.execute("select count(*) from public.interview_exercise")
    assert cur.fetchone() == (0,)
    # L'entretien supprimé, ses exercices partent avec lui.
    as_user(cur, alice)
    cur.execute("select title, difficulty, rules, to_practice from public.interview_exercise")
    assert cur.fetchall() == [
        (
            "Fusionner deux carnets d'ordres",
            "medium",
            ["Garder l'ordre de prix.", "Pas de doublon."],
            ["Carnets vides."],
        )
    ]
    cur.execute("delete from public.interview where id = %s", (hers,))
    cur.execute("select count(*) from public.interview_exercise")
    assert cur.fetchone() == (0,)


def test_un_exercice_a_un_titre_et_une_difficulte_connue(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    hers = interview(cur)
    refused(
        db,
        lambda c: (as_user(c, alice), exercise(c, hers, title="  ")),
        why="interview_exercise_title_check",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), exercise(c, hers, difficulty="brutal")),
        why="interview_exercise_difficulty_check",
    )


def test_mes_reponses_restent_a_moi_et_suivent_leur_exercice(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    ex = exercise(cur, interview(cur))
    cur.execute(
        "insert into public.interview_answer (exercise_id, label, code) values (%s, 'Rendu', %s)",
        (ex, "def merge_books(bids, asks):\n    return sorted(bids + asks)\n"),
    )
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(
                "insert into public.interview_answer (exercise_id, code) values (%s, 'x = 1')",
                (ex,),
            ),
        ),
        why="interview_answer_exercise_fkey",
    )
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute(
                "insert into public.interview_answer (exercise_id, code) values (%s, '')", (ex,)
            ),
        ),
        why="interview_answer_code_check",
    )
    as_user(cur, bob)
    cur.execute("select count(*) from public.interview_answer")
    assert cur.fetchone() == (0,)
    as_user(cur, alice)
    cur.execute("delete from public.interview_exercise where id = %s", (ex,))
    cur.execute("select count(*) from public.interview_answer")
    assert cur.fetchone() == (0,)


def test_une_ressource_est_un_lien_web(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    hers = interview(cur)
    put = "insert into public.interview_resource (interview_id, title, url) values (%s, %s, %s)"
    cur.execute(put, (hers, "Documentation pandas", "https://pandas.pydata.org/docs/"))
    for url in ("javascript:alert(1)", "data:text/html,x", "ftp://exemple.org", "https://"):
        refused(
            db,
            lambda c, url=url: (as_user(c, alice), c.execute(put, (hers, "Lien", url))),
            why="interview_resource_url_check",
        )
    refused(
        db,
        lambda c: (as_user(c, bob), c.execute(put, (hers, "Lien", "https://exemple.org"))),
        why="interview_resource_interview_fkey",
    )
    as_user(cur, bob)
    cur.execute("select count(*) from public.interview_resource")
    assert cur.fetchone() == (0,)


BUCKET = "interview-files"
PUT_OBJECT = "insert into storage.objects (bucket_id, name) values (%s, %s)"


def capture(cur, user_id: str, interview_id: str, mime: str = "image/jpeg", **cols) -> str:
    file_id = str(uuid.uuid4())
    ext = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}.get(mime, "bin")
    path = cols.pop("storage_path", f"{user_id}/{interview_id}/{file_id}.{ext}")
    cur.execute(
        "insert into public.interview_file (id, interview_id, storage_path, mime, bytes) "
        "values (%s, %s, %s, %s, %s) returning storage_path",
        (file_id, interview_id, path, mime, cols.pop("bytes", 480_000)),
    )
    return cur.fetchone()[0]


def objects(cur) -> list[str]:
    cur.execute("select name from storage.objects where bucket_id = %s order by name", (BUCKET,))
    return [r[0] for r in cur.fetchall()]


def test_le_bucket_des_captures_est_prive_et_borne(db):
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "select public, file_size_limit, allowed_mime_types from storage.buckets where id = %s",
        (BUCKET,),
    )
    assert cur.fetchone() == (False, 5_242_880, ["image/jpeg", "image/png", "image/webp"])


def test_une_capture_se_depose_dans_mon_dossier_et_ne_se_lit_que_par_moi(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    hers = interview(cur)
    path = capture(cur, alice, hers)
    cur.execute(PUT_OBJECT, (BUCKET, path))
    # Bob : il ne la voit pas, ne la retire pas, ne dépose rien dans le dossier d'Alice.
    as_user(cur, bob)
    assert objects(cur) == []
    cur.execute("delete from storage.objects where bucket_id = %s", (BUCKET,))
    assert cur.rowcount == 0
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(PUT_OBJECT, (BUCKET, f"{alice}/{hers}/{uuid.uuid4()}.jpg")),
        ),
        why="row-level security",
    )
    cur.execute("select count(*) from public.interview_file")
    assert cur.fetchone() == (0,)
    as_user(cur, alice)
    assert objects(cur) == [path]
    cur.execute("delete from storage.objects where bucket_id = %s and name = %s", (BUCKET, path))
    assert cur.rowcount == 1


def test_pas_d_objet_sans_capture_enregistree(db, people):
    """Le stockage n'est pas un espace libre : un objet n'entre que pour une capture du compte."""
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    hers = interview(cur)
    stray = f"{alice}/{hers}/{uuid.uuid4()}.jpg"
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute(PUT_OBJECT, (BUCKET, stray))),
        why="row-level security",
    )


def test_le_chemin_d_une_capture_est_impose_et_son_type_une_image(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    hers = interview(cur)
    for bad in (
        f"{bob}/{hers}/x.jpg",
        f"{alice}/{hers}/../x.jpg",
        f"{alice}/autre/{uuid.uuid4()}.jpg",
    ):
        refused(
            db,
            lambda c, bad=bad: (as_user(c, alice), capture(c, alice, hers, storage_path=bad)),
            why="interview_file_path_check",
        )
    refused(
        db,
        lambda c: (as_user(c, alice), capture(c, alice, hers, mime="application/pdf")),
        why="interview_file_mime_check",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), capture(c, alice, hers, bytes=6_000_000)),
        why="interview_file_bytes_check",
    )
    # Pas de capture dans l'entretien d'un autre.
    refused(
        db, lambda c: (as_user(c, bob), capture(c, bob, hers)), why="interview_file_interview_fkey"
    )


def test_deux_cents_captures_au_plus_par_compte(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    hers = interview(cur)
    cur.execute(
        "insert into public.interview_file (id, interview_id, storage_path, mime, bytes) "
        "select g.id, %s, %s || '/' || %s || '/' || g.id || '.png', 'image/png', 1000 "
        "from (select gen_random_uuid() as id from generate_series(1, 200)) g",
        (hers, alice, hers),
    )
    refused(db, lambda c: (as_user(c, alice), capture(c, alice, hers)), why="interview_file_cap")


ATTEMPT = (
    "insert into public.interview_attempt "
    "(exercise_id, started_at, finished_at, elapsed_seconds, time_limit_seconds, "
    "code, tests, status, passed, failed, results) "
    "values (%s, now() - interval '20 minutes', now(), 1200, 1800, %s, %s, %s, %s, %s, %s::jsonb)"
)


def attempt(
    cur, ex: str, status: str = "passed", passed: int = 2, failed: int = 0, results: str = "[]"
) -> None:
    cur.execute(
        ATTEMPT,
        (
            ex,
            "def merge_books(b, a):\n    return []\n",
            "def test_vide():\n    assert True\n",
            status,
            passed,
            failed,
            results,
        ),
    )


def test_mes_essais_sont_a_moi(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    ex = exercise(cur, interview(cur))
    attempt(cur, ex, results='[{"name": "test_vide", "status": "passed"}]')
    refused(db, lambda c: (as_user(c, bob), attempt(c, ex)), why="interview_attempt_exercise_fkey")
    for status in ("passed", "failed", "error", "timeout", "no_tests"):
        attempt(cur, ex, status=status)
    refused(
        db,
        lambda c: (as_user(c, alice), attempt(c, ex, status="génial")),
        why="interview_attempt_status_check",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), attempt(c, ex, results='{"pas": "une liste"}')),
        why="interview_attempt_results_check",
    )
    as_user(cur, bob)
    cur.execute("select count(*) from public.interview_attempt")
    assert cur.fetchone() == (0,)


def test_les_cinquante_derniers_essais_d_un_exercice_sont_gardes(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    ex, other = exercise(cur, interview(cur)), exercise(cur, interview(cur))
    for _ in range(55):
        attempt(cur, ex)
    attempt(cur, other)
    cur.execute("select exercise_id, count(*) from public.interview_attempt group by 1 order by 2")
    assert [n for _, n in cur.fetchall()] == [1, 50]


def test_un_import_rejoue_met_a_jour_au_lieu_de_doubler(db, people):
    """La clé d'import est unique PAR COMPTE : rejouer l'import d'Alice retrouve ses lignes ;
    Bob peut importer une base qui porte la même clé, chez lui."""
    alice, bob = people
    cur = db.cursor()
    upsert = (
        "insert into public.interview (company, outcome, import_key) "
        "values ('Acme Capital', %s, 'acme-2026-10-01') "
        "on conflict (user_id, import_key) do update set outcome = excluded.outcome returning id"
    )
    as_user(cur, alice)
    cur.execute(upsert, ("pending",))
    first = cur.fetchone()[0]
    cur.execute(upsert, ("passed",))
    assert cur.fetchone()[0] == first
    as_user(cur, bob)
    cur.execute(upsert, ("pending",))
    assert cur.fetchone()[0] != first
    as_user(cur, alice)
    cur.execute("select outcome from public.interview")
    assert cur.fetchall() == [("passed",)]
    ex_upsert = (
        "insert into public.interview_exercise (interview_id, title, import_key) "
        "values (%s, %s, 'acme-2026-10-01:ex-1') "
        "on conflict (user_id, import_key) do update set title = excluded.title returning id"
    )
    cur.execute(ex_upsert, (first, "Fusionner deux carnets"))
    ex = cur.fetchone()[0]
    cur.execute(ex_upsert, (first, "Fusionner deux carnets d'ordres"))
    assert cur.fetchone()[0] == ex
    for table, cols, vals in (
        ("interview_answer", "exercise_id, code", (ex, "x = 1")),
        ("interview_resource", "interview_id, title, url", (first, "Doc", "https://exemple.org")),
    ):
        sql = (
            f"insert into public.{table} ({cols}, import_key) "
            f"values ({', '.join(['%s'] * len(vals))}, 'k:1') "
            "on conflict (user_id, import_key) do nothing"
        )
        cur.execute(sql, vals)
        cur.execute(sql, vals)
        cur.execute(f"select count(*) from public.{table}")
        assert cur.fetchone() == (1,), table
    refused(
        db,
        lambda c: (as_user(c, alice), interview(c, import_key="pas une clé ; drop")),
        why="interview_import_key_check",
    )


def test_cinq_cents_entretiens_au_plus_par_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(
        "insert into public.interview (company) select 'Acme ' || g from generate_series(1, 500) g"
    )
    refused(db, lambda c: (as_user(c, alice), interview(c)), why="interview_cap")
    # Le plafond est celui du compte : Bob n'en est pas gêné.
    as_user(cur, bob)
    interview(cur)
