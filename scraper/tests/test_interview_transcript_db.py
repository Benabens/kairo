"""Tests SQL de la migration 249 : la transcription d'un entretien, ses moments, et les réponses de
référence de ses exercices.

Privé comme le reste des entretiens (142) : chaque compte ne lit et n'écrit que ses lignes. Une
réponse de référence n'est JAMAIS écrite par un compte : il la demande (RPC, abonnement requis), le
worker l'écrit, et ne lit pour cela que la question. Sans abonnement, rien ne se lit ni ne se
demande.

Les questions de ces tests sont inventées. Ignoré sans KAIRO_TEST_DB_URL (jamais la prod).
"""

from __future__ import annotations

import json
import os

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

LINES = [
    {"at": 4, "who": "them", "text": "How do you size a cache?"},
    {"at": 9, "who": "me", "text": "I start from the working set."},
    {"at": 60, "who": "them", "text": "You would join the platform team."},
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
def people(db) -> tuple[str, str]:
    cur = db.cursor()
    as_admin(cur)
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def interview(cur, user: str) -> str:
    as_user(cur, user)
    cur.execute(
        "insert into public.interview (company, role, notes) "
        "values ('Acme', 'ML intern', 'note privée') returning id"
    )
    return str(cur.fetchone()[0])


def exercise(cur, interview_id: str, title: str = "How do you size a cache?") -> str:
    cur.execute(
        "insert into public.interview_exercise (interview_id, title, format, statement) "
        "values (%s, %s, 'Question orale', 'Posée au début') returning id",
        (interview_id, title),
    )
    return str(cur.fetchone()[0])


def transcript(cur, interview_id: str, lines=LINES, raw=None, key: str | None = "mcp:t1") -> str:
    cur.execute(
        "insert into public.interview_transcript "
        "(interview_id, source, started_at, duration_seconds, lines, raw, import_key) "
        "values (%s, 'copilote', now(), 120, %s, %s, %s) returning id",
        (interview_id, json.dumps(lines), json.dumps(raw or {"transcript": ["uh"]}), key),
    )
    return str(cur.fetchone()[0])


def moment(cur, interview_id, transcript_id, exercise_id=None, start=0, end=1, kind="question"):
    cur.execute(
        "insert into public.interview_moment "
        "(interview_id, transcript_id, exercise_id, kind, title, from_line, to_line) "
        "values (%s, %s, %s, %s, 'Le cache', %s, %s) returning id",
        (interview_id, transcript_id, exercise_id, kind, start, end),
    )
    return str(cur.fetchone()[0])


def ask(cur, *exercises, again: bool = False) -> int:
    cur.execute(
        "select public.interview_reference_request(%s::uuid[], %s)", (list(exercises), again)
    )
    return cur.fetchone()[0]


def jobs(cur, user: str) -> list[tuple]:
    as_admin(cur)
    cur.execute(
        "select backend, status from public.llm_job "
        "where user_id = %s and kind = 'interview_reference'",
        (user,),
    )
    return cur.fetchall()


def subscribe(cur, user: str) -> None:
    as_admin(cur)
    cur.execute(
        "insert into public.subscription (user_id, plan, status, current_period_end) "
        "values (%s, 'pro', 'active', now() + interval '20 days')",
        (user,),
    )


def paywall(cur) -> None:
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")


def test_une_transcription_et_ses_moments_ne_se_lisent_que_par_leur_compte(db, people) -> None:
    alice, bob = people
    cur = db.cursor()
    itw = interview(cur, alice)
    ex = exercise(cur, itw)
    t = transcript(cur, itw)
    moment(cur, itw, t, ex)
    cur.execute("select raw from public.interview_transcript")
    assert cur.fetchone()[0] == {"transcript": ["uh"]}  # l'export d'origine reste entier
    as_user(cur, bob)
    for table in ("interview_transcript", "interview_moment", "interview_reference"):
        cur.execute(f"select count(*) from public.{table}")
        assert cur.fetchone()[0] == 0
    # Bob connaît les identifiants : il ne rattache rien à l'entretien d'Alice.
    refused(db, lambda c: (as_user(c, bob), transcript(c, itw, key="mcp:t2")), why="foreign key")
    for become in (as_anon, as_service):
        refused(
            db,
            lambda c, become=become: (
                become(c),
                c.execute("select 1 from public.interview_transcript"),
            ),
            why="permission denied",
        )


def test_une_transcription_ne_se_reecrit_pas_et_s_importe_une_fois(db, people) -> None:
    alice, _ = people
    cur = db.cursor()
    itw = interview(cur, alice)
    transcript(cur, itw)
    refused(
        db,
        lambda c: c.execute("update public.interview_transcript set summary = '{}'"),
        why="permission denied",
    )
    refused(db, lambda c: transcript(c, itw), why="interview_transcript_import_key")
    refused(db, lambda c: transcript(c, itw, lines=[], key=None), why="lines_check")


def test_un_moment_designe_une_plage_de_la_transcription(db, people) -> None:
    alice, _ = people
    cur = db.cursor()
    itw = interview(cur, alice)
    t = transcript(cur, itw)
    moment(cur, itw, t, kind="pitch", start=2, end=2)
    refused(db, lambda c: moment(c, itw, t, start=1, end=0), why="range_check")
    refused(db, lambda c: moment(c, itw, t, start=2, end=2), why="interview_moment_start")
    other = interview(cur, alice)
    foreign = exercise(cur, other)
    # Un exercice d'un autre entretien, même du compte, ne s'y rattache pas.
    refused(db, lambda c: moment(c, itw, t, foreign, start=0), why="foreign key")


def test_supprimer_un_exercice_rend_son_moment_a_la_transcription(db, people) -> None:
    alice, _ = people
    cur = db.cursor()
    itw = interview(cur, alice)
    ex = exercise(cur, itw)
    t = transcript(cur, itw)
    moment(cur, itw, t, ex)
    ask(cur, ex)
    cur.execute("delete from public.interview_exercise where id = %s", (ex,))
    cur.execute("select exercise_id, interview_id from public.interview_moment")
    assert [(a, str(b)) for a, b in cur.fetchall()] == [(None, itw)]
    cur.execute("select count(*) from public.interview_reference")
    assert cur.fetchone()[0] == 0
    cur.execute("delete from public.interview where id = %s", (itw,))
    cur.execute("select count(*) from public.interview_transcript")
    assert cur.fetchone()[0] == 0


def test_demander_une_reponse_ouvre_un_seul_job_sur_le_bon_backend(db, people) -> None:
    alice, _ = people
    cur = db.cursor()
    itw = interview(cur, alice)
    a, b = exercise(cur, itw), exercise(cur, itw, "What is a load balancer?")
    assert ask(cur, a, b) == 2
    assert ask(cur, a) == 0  # déjà en file
    assert jobs(cur, alice) == [("sdk", "queued")]
    as_admin(cur)
    cur.execute("select 1 from auth.users where id = %s", (OWNER_ID,))
    if cur.fetchone():
        mine = interview(cur, OWNER_ID)
        assert ask(cur, exercise(cur, mine)) == 1
        assert jobs(cur, OWNER_ID) == [("claude-cli", "queued")]


def test_on_ne_demande_que_pour_ses_exercices(db, people) -> None:
    alice, bob = people
    cur = db.cursor()
    ex = exercise(cur, interview(cur, alice))
    refused(db, lambda c: (as_user(c, bob), ask(c, ex)), why="exercice inconnu")
    refused(db, lambda c: (as_user(c, alice), ask(c)), why="de 1 à 60")
    refused(db, lambda c: (as_anon(c), ask(c, ex)), why="permission denied")


def test_seul_le_worker_ecrit_et_il_ne_lit_que_la_question(db, people) -> None:
    alice, _ = people
    cur = db.cursor()
    ex = exercise(cur, interview(cur, alice))
    ask(cur, ex)
    refused(
        db,
        lambda c: c.execute("update public.interview_reference set body = 'à moi', status='ready'"),
        why="permission denied",
    )
    refused(
        db,
        lambda c: c.execute(
            "insert into public.interview_reference (exercise_id, status, body) "
            "values (%s, 'ready', 'x')",
            (ex,),
        ),
        why="permission denied",
    )
    refused(
        db,
        lambda c: c.execute("select * from public.interview_reference_work(%s)", (alice,)),
        why="permission denied",
    )
    as_service(cur)
    cur.execute("select * from public.interview_reference_work(%s, 5)", (alice,))
    (row,) = cur.fetchall()
    read = dict(zip([d.name for d in cur.description], row, strict=True))
    assert (str(read["exercise_id"]), read["title"]) == (ex, "How do you size a cache?")
    assert "note privée" not in json.dumps(read, default=str)
    cur.execute(
        "update public.interview_reference set status = 'ready', body = 'Par le working set.', "
        "ready_at = now() where exercise_id = %s",
        (ex,),
    )
    as_user(cur, alice)
    cur.execute("select status, body from public.interview_reference")
    assert cur.fetchall() == [("ready", "Par le working set.")]
    # Prête : pas redemandée par mégarde ; « Refaire » la remet en file sans effacer l'ancienne.
    assert ask(cur, ex) == 0
    assert ask(cur, ex, again=True) == 1
    cur.execute("select status, body from public.interview_reference")
    assert cur.fetchall() == [("queued", "Par le working set.")]


def test_sans_abonnement_ni_transcription_ni_reponse(db, people) -> None:
    alice, bob = people
    cur = db.cursor()
    subscribe(cur, alice)
    ex = exercise(cur, interview(cur, alice))
    his = interview(cur, bob)
    his_ex = exercise(cur, his)
    transcript(cur, his)
    ask(cur, his_ex)
    paywall(cur)
    as_user(cur, alice)
    assert ask(cur, ex) == 1
    as_user(cur, bob)
    for table in ("interview_transcript", "interview_moment", "interview_reference"):
        cur.execute(f"select count(*) from public.{table}")
        assert cur.fetchone()[0] == 0, table
    refused(db, lambda c: (as_user(c, bob), ask(c, his_ex)), why="Abonnement Kairo requis")
