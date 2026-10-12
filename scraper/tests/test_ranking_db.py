"""Tests SQL — classement par faisabilité (migrations 090, 091, 092).

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_ranking_db.py -q

Sous les rôles et les claims que pose PostgREST, jamais en superutilisateur. Ignoré sans
KAIRO_TEST_DB_URL (jamais la prod).
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from tests.pgtenancy import (
    OWNER_ID,
    add_offer,
    as_admin,
    as_owner,
    as_service,
    as_user,
    make_user,
    note,
)

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SQL = Path(__file__).resolve().parents[2] / "supabase"
MIGRATIONS = [
    SQL / "migrations/090_profile_feasibility.sql",
    SQL / "migrations/091_catalogue_signals_duplicates.sql",
    SQL / "migrations/092_opportunity_user_rank.sql",
]
ROLLBACKS = [
    SQL / "rollback/092_opportunity_user_rank_down.sql",
    SQL / "rollback/091_catalogue_signals_duplicates_down.sql",
    SQL / "rollback/090_profile_feasibility_down.sql",
]
FACTS = json.dumps(
    {"v": 1, "countries": ["DE"], "level": "msc", "level_quote": "Master's students"}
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
def cur(db):
    cur = db.cursor()
    as_admin(cur)
    cur.execute("select to_regprocedure('public.kairo_catalogue_facts_set(jsonb)') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("migrations 090-092 non appliquées à cette base")
    return cur


def refused(db, cur, sql: str, params: tuple = ()) -> str:
    """Exécute une écriture qui doit être refusée ; rend le message de la base."""
    import psycopg

    cur.execute("savepoint attempt")
    try:
        cur.execute(sql, params)
    except psycopg.Error as exc:
        cur.execute("rollback to savepoint attempt")
        return str(exc.diag.message_primary or exc)
    cur.execute("rollback to savepoint attempt")
    raise AssertionError(f"écriture acceptée : {sql}")


def facts_of(cur, opp: str) -> tuple:
    cur.execute(
        "select signals, cluster_key, duplicate_of::text from public.opportunity where id = %s",
        (opp,),
    )
    return cur.fetchone()


def set_facts(cur, rows: list[dict]) -> int:
    cur.execute("select public.kairo_catalogue_facts_set(%s::jsonb)", (json.dumps(rows),))
    return cur.fetchone()[0]


# --------------------------------------------------------------------------- #
# 090 — le profil déclare sa mobilité et ses langues
# --------------------------------------------------------------------------- #
def test_an_account_declares_where_it_may_work_and_what_it_speaks(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    as_user(cur, alice)
    cur.execute("insert into public.profile (headline) values ('Stage en data')")
    cur.execute("select work_countries, visa_countries, languages from public.profile")
    assert cur.fetchone() == ([], [], [])  # défaut neutre : aucune règle
    cur.execute(
        "update public.profile set work_countries = %s, visa_countries = %s, languages = %s",
        (["EU", "CH"], ["US"], ["fr", "en"]),
    )
    cur.execute("select work_countries, languages from public.profile")
    assert cur.fetchone() == (["EU", "CH"], ["fr", "en"])


def test_only_codes_are_accepted_for_everyone(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    as_user(cur, alice)
    cur.execute("insert into public.profile (headline) values ('Stage en data')")
    for column, value in (
        ("work_countries", ["France"]),
        ("visa_countries", ["us"]),
        ("languages", ["Français"]),
        ("languages", ["FR"]),
        ("work_countries", ["FR"] * 81),
    ):
        refused(db, cur, f"update public.profile set {column} = %s", (value,))
    as_owner(cur)  # le propriétaire n'est pas exempté : ce sont des codes, pas son texte
    assert "code" in refused(
        db,
        cur,
        "insert into public.profile (headline, work_countries) values ('Ben', %s)",
        (["Suisse"],),
    )


def test_an_account_cannot_declare_for_another(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    bob = make_user(cur, "bob@example.com")
    as_user(cur, bob)
    cur.execute("insert into public.profile (headline) values ('Bob')")
    as_user(cur, alice)
    cur.execute("update public.profile set languages = %s where user_id = %s", (["fr"], bob))
    assert cur.rowcount == 0
    as_service(cur)
    cur.execute("select languages from public.profile where user_id = %s", (bob,))
    assert cur.fetchone() == ([],)


# --------------------------------------------------------------------------- #
# 091 — faits du catalogue, doublons
# --------------------------------------------------------------------------- #
def test_facts_are_written_in_bulk_by_workers_only(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    as_service(cur)
    kept, copy = add_offer(cur, "SDE Intern", "Amazon.com"), add_offer(cur, "SDE Intern", "Amazon")
    written = set_facts(
        cur,
        [
            {
                "id": kept,
                "signals": json.loads(FACTS),
                "cluster_key": "amazon|sde intern|berlin|internship",
            },
            {
                "id": copy,
                "cluster_key": "amazon|sde intern|berlin|internship",
                "duplicate_of": kept,
            },
        ],
    )
    assert written == 2
    assert facts_of(cur, kept) == (json.loads(FACTS), "amazon|sde intern|berlin|internship", None)
    assert facts_of(cur, copy) == (None, "amazon|sde intern|berlin|internship", kept)
    # Une clé absente n'est pas écrite ; `duplicate_of` vide rend la ligne visible.
    set_facts(cur, [{"id": copy, "duplicate_of": None}])
    assert facts_of(cur, copy) == (None, "amazon|sde intern|berlin|internship", None)
    as_user(cur, alice)
    assert "permission denied" in refused(
        db,
        cur,
        "select public.kairo_catalogue_facts_set(%s::jsonb)",
        (json.dumps([{"id": kept, "cluster_key": "x"}]),),
    )


def test_a_row_is_never_its_own_copy_and_private_offers_have_no_shared_facts(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    as_service(cur)
    opp = add_offer(cur)
    assert set_facts(cur, [{"id": opp, "duplicate_of": opp}]) == 0
    as_user(cur, alice)
    cur.execute(
        "insert into public.opportunity (space, kind, title, company, source, dedupe_hash) "
        "values ('internship', 'internship', 'Mon offre', 'Acme', 'manual', 'x') returning id"
    )
    private = str(cur.fetchone()[0])
    as_service(cur)
    assert set_facts(cur, [{"id": private, "cluster_key": "acme|mon offre||internship"}]) == 0


def test_a_changed_text_resets_the_facts_read_from_it(db, cur) -> None:
    as_service(cur)
    opp = add_offer(cur, description="Master's students only.", location="Berlin, Germany")
    set_facts(
        cur, [{"id": opp, "signals": json.loads(FACTS), "cluster_key": "acme|x|berlin|internship"}]
    )
    # Une écriture qui ne touche pas au texte ne remet rien à zéro.
    cur.execute("update public.opportunity set salary_min = 1000 where id = %s", (opp,))
    assert facts_of(cur, opp)[:2] == (json.loads(FACTS), "acme|x|berlin|internship")
    # La description change : les faits repartent de zéro, la clé de doublon reste.
    cur.execute("update public.opportunity set description = 'Open to all.' where id = %s", (opp,))
    assert facts_of(cur, opp)[:2] == (None, "acme|x|berlin|internship")
    # Le lieu change : les deux repartent.
    set_facts(cur, [{"id": opp, "signals": json.loads(FACTS)}])
    cur.execute("update public.opportunity set location = 'Paris, France' where id = %s", (opp,))
    assert facts_of(cur, opp)[:2] == (None, None)
    # La même écriture apporte les nouveaux faits : ils sont gardés.
    cur.execute(
        "update public.opportunity set title = 'Autre titre', signals = %s::jsonb, "
        "cluster_key = 'acme|autre titre|paris|internship' where id = %s",
        (FACTS, opp),
    )
    assert facts_of(cur, opp)[:2] == (json.loads(FACTS), "acme|autre titre|paris|internship")


def test_an_offer_that_opens_leaves_the_quotes_of_the_closed_source_behind(db, cur) -> None:
    as_service(cur)
    opp = add_offer(cur, source="jobspy:linkedin", description="Texte LinkedIn.")
    set_facts(cur, [{"id": opp, "signals": json.loads(FACTS)}])
    # Même titre, même lieu, même description fournie : seule la source change.
    cur.execute(
        "update public.opportunity set source = 'ats:greenhouse:acme' where id = %s", (opp,)
    )
    cur.execute("select owner_only, signals from public.opportunity where id = %s", (opp,))
    assert cur.fetchone() == (False, None)


def test_deleting_the_kept_row_frees_its_copies(db, cur) -> None:
    as_service(cur)
    kept, copy = add_offer(cur), add_offer(cur)
    set_facts(cur, [{"id": copy, "duplicate_of": kept}])
    cur.execute("delete from public.opportunity where id = %s", (kept,))
    assert facts_of(cur, copy)[2] is None


# --------------------------------------------------------------------------- #
# 092 — la lecture d'un compte : note d'intérêt et note corrigée
# --------------------------------------------------------------------------- #
def test_the_view_gives_each_account_its_two_scores_and_the_catalogue_facts(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    as_service(cur)
    opp = add_offer(cur)
    closed = add_offer(cur, "Réservée", source="jobspy:linkedin")
    set_facts(cur, [{"id": opp, "signals": json.loads(FACTS), "cluster_key": "k"}])
    note(
        cur,
        alice,
        opp,
        35,
        score_reason="niveau master demandé — Stage.",
        base_score=88,
        base_reason="Stage.",
        rank_version="rank-v1-abc",
        rank_flags=["niveau:trop-haut"],
    )
    note(cur, OWNER_ID, opp, 88, base_score=88, rank_version="rank-v1-def")
    as_user(cur, alice)
    cur.execute(
        "select id::text, score, base_score, base_reason, rank_version, rank_flags, "
        "signals ->> 'level', cluster_key, duplicate_of from public.my_opportunity"
    )
    assert cur.fetchall() == [
        (opp, 35, 88, "Stage.", "rank-v1-abc", ["niveau:trop-haut"], "msc", "k", None)
    ]
    assert closed not in {opp}  # l'offre fermée n'est pas dans sa vue (ligne ci-dessus : une seule)
    as_owner(cur)
    cur.execute(
        "select score, rank_version, rank_flags from public.my_opportunity where id = %s", (opp,)
    )
    assert cur.fetchone() == (88, "rank-v1-def", [])  # sa lecture à lui ; drapeaux jamais NULL


def test_an_account_cannot_write_its_own_scores(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    as_service(cur)
    opp = add_offer(cur)
    note(cur, alice, opp, 35, base_score=88)
    as_user(cur, alice)
    assert "permission denied" in refused(
        db, cur, "update public.opportunity_user set base_score = 100, score = 100"
    )
    as_service(cur)
    assert "opportunity_user_base_score_check" in refused(
        db,
        cur,
        "update public.opportunity_user set base_score = 101 where opportunity_id = %s",
        (opp,),
    )


def test_rollback_gives_the_interest_scores_back_then_migrations_replay(db, cur) -> None:
    alice = make_user(cur, "alice@example.com")
    as_service(cur)
    ranked, copy, legacy = add_offer(cur), add_offer(cur), add_offer(cur)
    note(
        cur,
        alice,
        ranked,
        53,
        score_reason="États-Unis : visa à obtenir — Stage.",
        base_score=96,
        base_reason="Stage.",
        rank_version="rank-v1-abc",
    )
    note(
        cur,
        alice,
        copy,
        0,
        score_reason="[doublon] même annonce",
        rank_version="rank-v1-abc",
        rank_flags=["doublon"],
    )
    note(cur, alice, legacy, 70, score_reason="jamais recalculée")
    as_admin(cur)
    for path in ROLLBACKS:
        cur.execute(path.read_text())
    cur.execute(
        "select opportunity_id::text, score, score_reason from public.opportunity_user "
        "where user_id = %s",
        (alice,),
    )
    assert {r[0]: r[1:] for r in cur.fetchall()} == {
        ranked: (96, "Stage."),
        copy: (None, None),
        legacy: (70, "jamais recalculée"),
    }
    as_user(cur, alice)
    cur.execute("select count(*) from public.my_opportunity")  # la vue d'avant marche
    assert cur.fetchone()[0] == 3
    as_admin(cur)
    for path in MIGRATIONS:  # rejouables, deux fois de suite
        cur.execute(path.read_text())
        cur.execute(path.read_text())
    as_user(cur, alice)
    cur.execute(
        "select base_score, rank_flags, signals from public.my_opportunity where id = %s", (ranked,)
    )
    assert cur.fetchone() == (None, [], None)
