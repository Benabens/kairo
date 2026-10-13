"""Tests SQL des réponses retenues (migration 115) : « retenir pour mes prochaines
candidatures » — ce que la personne a répondu dans le panneau du copilote et demandé de garder.

Une table par compte : chacun n'y lit et n'y écrit que ses lignes ; le worker (service_role) les
LIT, pour remplir, et n'y écrit jamais. La base refuse elle-même ce qui n'a rien à y faire : une
question de diversité ou de droit au travail (ces réponses-là ne vivent que chiffrées, dans le
profil candidat), une réponse qui n'est ni un texte ni une liste de textes, un fait du profil
hors de ceux qu'une réponse peut compléter.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os

import pytest

from tests.pgtenancy import as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

INSERT = (
    "insert into public.copilot_answer (scope, question, label, value, options, profile_key) "
    "values (%s, %s, %s, %s::jsonb, %s::jsonb, %s)"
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
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def keep(cur, label: str, value: object, *, scope: str = "", options=None, key=None) -> None:
    question = " ".join(label.lower().split())
    listed = None if options is None else json.dumps(options)  # None : un champ libre
    params = (scope, question, label, json.dumps(value), listed, key)
    cur.execute(INSERT, params)


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def test_chacun_ne_lit_et_n_ecrit_que_ses_reponses(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    keep(cur, "When did you first hear about HRT?", "University Program", scope="hrt")
    keep(cur, "End date month", "July", options=["June", "July"], key="education.graduation_month")
    cur.execute("select label, value, scope, profile_key from public.copilot_answer order by label")
    assert cur.fetchall() == [
        ("End date month", "July", "", "education.graduation_month"),
        ("When did you first hear about HRT?", "University Program", "hrt", None),
    ]
    # Bob ne voit rien d'Alice, n'en modifie rien, n'en efface rien.
    as_user(cur, bob)
    cur.execute("select count(*) from public.copilot_answer")
    assert cur.fetchone() == (0,)
    cur.execute("update public.copilot_answer set value = '\"x\"'::jsonb")
    cur.execute("delete from public.copilot_answer")
    assert (cur.rowcount, cur.rowcount) == (0, 0)
    as_admin(cur)
    cur.execute("select count(*) from public.copilot_answer where user_id = %s", (alice,))
    assert cur.fetchone() == (2,)
    # Ni écrire une ligne au nom d'Alice.
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(
                "insert into public.copilot_answer (user_id, question, label, value) "
                "values (%s, 'q', 'Q', '\"x\"'::jsonb)",
                (alice,),
            ),
        ),
        why="row-level security",
    )


def test_la_meme_question_n_a_qu_une_reponse_par_employeur(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    keep(cur, "Have you worked here before?", "No", scope="acme")
    keep(cur, "Have you worked here before?", "Yes", scope="globex")
    refused(
        db,
        lambda c: (as_user(c, alice), keep(c, "Have you worked here before?", "Yes", scope="acme")),
        why="duplicate key",
    )
    # La remplacer, c'est la réécrire (ce que fait l'app : upsert sur sa clé).
    as_user(cur, alice)
    cur.execute(
        "insert into public.copilot_answer (scope, question, label, value) "
        "values ('acme', 'have you worked here before?', 'Have you worked here before?', "
        "'\"Yes\"'::jsonb) on conflict (user_id, scope, question) do update "
        "set value = excluded.value, updated_at = now()"
    )
    cur.execute("select scope, value from public.copilot_answer order by scope")
    assert cur.fetchall() == [("acme", "Yes"), ("globex", "Yes")]


def test_le_worker_lit_sans_jamais_ecrire_et_un_visiteur_ne_voit_rien(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    keep(cur, "How did you hear about us?", ["LinkedIn"])
    as_service(cur)
    cur.execute("select label, value from public.copilot_answer where user_id = %s", (alice,))
    assert cur.fetchall() == [("How did you hear about us?", ["LinkedIn"])]
    refused(
        db,
        lambda c: (
            as_service(c),
            c.execute(
                "insert into public.copilot_answer (user_id, question, label, value) "
                "values (%s, 'q', 'Q', '\"x\"'::jsonb)",
                (alice,),
            ),
        ),
        why="permission denied",
    )
    refused(
        db,
        lambda c: (as_anon(c), c.execute("select 1 from public.copilot_answer")),
        why="permission denied",
    )


@pytest.mark.parametrize(
    "label",
    [
        "What is your gender?",
        "What is your race/ethnicity?",
        "Are you Hispanic/Latino?",
        "Veteran status",
        "Do you have a disability?",
        "Will you now, or in the future, require visa sponsorship?",
        "Are you legally authorized to work in the United States?",
        "What are your pronouns?",
        "Citizenship status",
        "Are you allowed to work in Switzerland without restriction?",
        "Do you hold a green card or are you a permanent resident?",
        "Marital status",
        "Sexe",
        "Date of birth",
    ],
)
def test_une_question_de_diversite_ou_de_droit_au_travail_n_y_entre_jamais(db, people, label):
    # Ces réponses ne vivent que chiffrées (apply_profile_secret) : jamais en clair ici.
    alice, _ = people
    refused(
        db,
        lambda c: (as_user(c, alice), keep(c, label, "Yes")),
        why="copilot_answer_label_check",
    )


def test_une_reponse_est_un_texte_ou_une_liste_de_textes_et_rien_d_autre(db, people):
    alice, _ = people
    for value in (12, True, None, {"a": 1}, ["ok", 3], "", [], "x" * 2001):
        refused(
            db,
            lambda c, v=value: (as_user(c, alice), keep(c, "Preferred office", v)),
            why="copilot_answer_value_check|null value",
        )
    for key in ("eeo.gender", "work_authorization.US.authorized", "identity.email", "n'importe"):
        refused(
            db,
            lambda c, k=key: (as_user(c, alice), keep(c, "Preferred office", "London", key=k)),
            why="copilot_answer_profile_key_check",
        )
    cur = db.cursor()
    as_user(cur, alice)
    keep(cur, "Preferred office", "London", options=["London", "Paris"])
    keep(cur, "Languages", ["French", "English"])
    cur.execute("select count(*) from public.copilot_answer")
    assert cur.fetchone() == (2,)


def test_un_compte_ne_garde_pas_plus_de_cinq_cents_reponses(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(
        "insert into public.copilot_answer (question, label, value) "
        "select 'q' || n, 'Q' || n, '\"x\"'::jsonb from generate_series(1, 500) as n"
    )
    refused(
        db,
        lambda c: (as_user(c, alice), keep(c, "One more question", "x")),
        why="500",
    )
    # Remplacer une réponse déjà là reste possible — comme le fait l'app : un upsert sur sa clé
    # (relecture du 13/10 : le plafond, posé « avant insertion », le refusait).
    as_user(cur, alice)
    cur.execute(
        "insert into public.copilot_answer (question, label, value) values ('q1', 'Q1', "
        "'\"y\"'::jsonb) on conflict (user_id, scope, question) do update "
        "set value = excluded.value, updated_at = now()"
    )
    cur.execute("select value from public.copilot_answer where question = 'q1'")
    assert cur.fetchone() == ("y",)
    cur.execute("select count(*) from public.copilot_answer")
    assert cur.fetchone() == (500,)
