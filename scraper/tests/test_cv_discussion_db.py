"""Tests SQL — « Mon CV », refonte du 02/11 (migration 198) : la Discussion d'une Ligne, les
Matériaux envoyés depuis Claude, le Crible (le Jury sans offre, contre les Cibles) et la
Révision (le Crible appliqué au CV de base, avec retour arrière).

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_cv_discussion_db.py -q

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
MIGRATION = SQL / "migrations/198_cv_discussion.sql"
ROLLBACK = SQL / "rollback/198_cv_discussion_down.sql"

ADD = "insert into public.cv_line (position, kind, section, text) values (%s, %s, %s, %s) returning id"
SEND = "select public.cv_chat_send(%s, %s, %s)::text"
MATERIAL = "select public.cv_material_add(%s, %s, %s, %s)::text"
RETRY = "select public.cv_chat_retry(%s)"
REVIEW = "select public.cv_review_request()::text"
APPLY = "select public.cv_base_apply(%s, %s)::text"
REVERT = "select public.cv_base_revert(%s)"
JURY = "select public.cv_jury_request(%s)::text"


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
    cur.execute("select to_regclass('public.cv_line_message') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("migration 198 non appliquée à cette base")
    return cur


@pytest.fixture
def people(cur) -> tuple[str, str]:
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def base_cv(cur, user_id: str) -> list[str]:
    """Un CV de base de quatre lignes (une entrée, sa puce, un projet, les compétences)."""
    as_user(cur, user_id)
    ids: list[str] = []
    for position, (kind, section, text) in enumerate(
        [
            ("experience", "Experience", "NanoSynex — Software Engineering Intern"),
            ("bullet", "Experience", "Built the acquisition pipeline in Python"),
            ("project", "Projects", "Simulateur de carnet d'ordres — C++"),
            ("skills", "Skills", "Languages: Python, C++, SQL"),
        ]
    ):
        cur.execute(ADD, (position, kind, section, text))
        ids.append(str(cur.fetchone()[0]))
    cur.execute("update public.cv_line set parent_id = %s where id = %s", (ids[0], ids[1]))
    return ids


def subscribe(cur, user: str) -> None:
    as_admin(cur)
    cur.execute(
        "insert into public.subscription (user_id, plan, status, current_period_end) "
        "values (%s, 'pro', 'active', now() + interval '20 days') on conflict (user_id) do update "
        "set status = 'active', current_period_end = excluded.current_period_end",
        (user,),
    )


def paywall(cur, on: bool) -> None:
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = %s", (on,))


def open_jobs(cur, user: str, kind: str) -> list[tuple[str, str]]:
    as_admin(cur)
    cur.execute(
        "select backend, status from public.llm_job where user_id = %s and kind = %s "
        "and status in ('queued', 'waiting', 'running')",
        (user, kind),
    )
    return cur.fetchall()


# --- la Discussion d'une Ligne ----------------------------------------------------------------


def test_un_message_ouvre_un_tour_de_discussion_par_la_file(cur, people):
    alice, _ = people
    exp, *_ = base_cv(cur, alice)
    as_user(cur, alice)
    cur.execute(
        SEND, (exp, "  J'ai écrit le pipeline d'acquisition, seul, en trois mois.  ", "voice")
    )
    message = cur.fetchone()[0]
    cur.execute(
        "select author, via, body, kind, title from public.cv_line_message where id = %s",
        (message,),
    )
    assert cur.fetchone() == (
        "person",
        "voice",
        "J'ai écrit le pipeline d'acquisition, seul, en trois mois.",
        None,
        None,
    )
    cur.execute(
        "select status, requested_at is not null from public.cv_line_chat where line_id = %s",
        (exp,),
    )
    assert cur.fetchone() == ("queued", True)
    # Un seul job ouvert par compte, quel que soit le nombre de messages ; un compte tiers → API.
    cur.execute(SEND, (exp, "Avec FastAPI et Postgres.", "keyboard"))
    assert open_jobs(cur, alice, "cv_chat") == [("sdk", "queued")]


def test_le_proprietaire_discute_sur_son_abonnement(cur):
    as_owner(cur)
    cur.execute(ADD, (0, "project", "Projects", "Kairo — CRM de candidatures"))
    line = str(cur.fetchone()[0])
    cur.execute(SEND, (line, "Je l'ai construit seul.", "keyboard"))
    assert open_jobs(cur, OWNER_ID, "cv_chat") == [("claude-cli", "queued")]


def test_chacun_ne_discute_que_sur_ses_lignes(db, cur, people):
    alice, bob = people
    exp, *_ = base_cv(cur, alice)
    as_user(cur, alice)
    cur.execute(SEND, (exp, "Ce que j'ai fait.", "keyboard"))
    refused(
        db,
        lambda c: (as_user(c, bob), c.execute(SEND, (exp, "Intrus", "keyboard"))),
        why="ligne inconnue",
    )
    as_user(cur, bob)
    cur.execute("select count(*) from public.cv_line_message")
    assert cur.fetchone() == (0,)
    cur.execute("select count(*) from public.cv_line_chat")
    assert cur.fetchone() == (0,)
    cur.execute("delete from public.cv_line_message")
    assert cur.rowcount == 0
    refused(
        db, lambda c: (as_anon(c), c.execute(SEND, (exp, "x", "keyboard"))), why="permission denied"
    )
    refused(
        db,
        lambda c: (as_anon(c), c.execute("select * from public.cv_line_message")),
        why="permission denied",
    )


def test_un_message_ne_s_ecrit_que_par_la_rpc_et_la_fiche_que_par_le_worker(db, cur, people):
    alice, _ = people
    exp, *_ = base_cv(cur, alice)
    as_user(cur, alice)
    cur.execute(SEND, (exp, "Ce que j'ai fait.", "keyboard"))
    # La personne ne se fait pas passer pour Kairo ou pour Claude, et n'écrit pas la Fiche rangée.
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute(
                "insert into public.cv_line_message (line_id, author, body) values (%s, 'kairo', 'x')",
                (exp,),
            ),
        ),
        why="permission denied",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute("update public.cv_line_chat set fiche = '{}'")),
        why="permission denied",
    )
    # Elle peut retirer un de ses messages (une Source qu'elle ne veut plus).
    cur.execute("delete from public.cv_line_message where line_id = %s", (exp,))
    assert cur.rowcount == 1
    # Le worker range la Fiche, répond, et ne touche pas au texte de la personne.
    as_service(cur)
    cur.execute(
        "update public.cv_line_chat set fiche = %s, status = 'done', answered_at = now() "
        "where line_id = %s",
        (json.dumps({"items": []}), exp),
    )
    assert cur.rowcount == 1
    cur.execute(
        "insert into public.cv_line_message (user_id, line_id, author, body) "
        "values (%s, %s, 'kairo', 'Combien de temps ?')",
        (alice, exp),
    )
    refused(
        db,
        lambda c: (as_service(c), c.execute("update public.cv_line set sheet = '{}'")),
        why="permission denied",
    )


def test_un_message_vide_trop_long_ou_d_une_voie_inconnue_est_refuse(db, cur, people):
    alice, _ = people
    exp, *_ = base_cv(cur, alice)
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute(SEND, (exp, "   ", "keyboard"))),
        why="message vide",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute(SEND, (exp, "x" * 4001, "keyboard"))),
        why="4 000",
    )
    refused(db, lambda c: (as_user(c, alice), c.execute(SEND, (exp, "ok", "fax"))), why="voie")


def test_la_cadence_de_la_discussion_est_bornee(db, cur, people):
    alice, _ = people
    exp, *_ = base_cv(cur, alice)
    as_admin(cur)
    cur.execute("select max_hits from public.rate_limit_rule where scope = 'cv_chat'")
    assert cur.fetchone() == (120,)
    cur.execute("update public.rate_limit_rule set max_hits = 2 where scope = 'cv_chat'")
    as_user(cur, alice)
    cur.execute(SEND, (exp, "un", "keyboard"))
    cur.execute(SEND, (exp, "deux", "keyboard"))
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute(SEND, (exp, "trois", "keyboard"))),
        why="trop de messages",
    )


def test_sans_abonnement_pas_de_discussion_mais_tout_se_relit(db, cur, people):
    alice, bob = people
    exp, *_ = base_cv(cur, bob)
    as_user(cur, bob)
    cur.execute(SEND, (exp, "Avant le verrou.", "keyboard"))
    paywall(cur, True)
    refused(
        db,
        lambda c: (as_user(c, bob), c.execute(SEND, (exp, "Après", "keyboard"))),
        why="Abonnement",
    )
    refused(
        db,
        lambda c: (as_user(c, bob), c.execute(MATERIAL, (exp, "Repo", "repo", "Résumé"))),
        why="Abonnement",
    )
    # Rien n'est effacé : abonné, il retrouve sa Discussion.
    subscribe(cur, bob)
    as_user(cur, bob)
    cur.execute("select body from public.cv_line_message where line_id = %s", (exp,))
    assert cur.fetchall() == [("Avant le verrou.",)]
    paywall(cur, False)


def test_relancer_un_tour_echoue(db, cur, people):
    alice, _ = people
    exp, *_ = base_cv(cur, alice)
    as_user(cur, alice)
    refused(db, lambda c: (as_user(c, alice), c.execute(RETRY, (exp,))), why="rien à relancer")
    cur.execute(SEND, (exp, "Ce que j'ai fait.", "keyboard"))
    as_service(cur)
    cur.execute("update public.cv_line_chat set status = 'error' where line_id = %s", (exp,))
    as_admin(cur)
    cur.execute(
        "update public.llm_job set status = 'failed' where user_id = %s and kind = 'cv_chat'",
        (alice,),
    )
    as_user(cur, alice)
    cur.execute(RETRY, (exp,))
    cur.execute("select status from public.cv_line_chat where line_id = %s", (exp,))
    assert cur.fetchone() == ("queued",)
    assert open_jobs(cur, alice, "cv_chat") == [("sdk", "queued")]


def test_une_ligne_supprimee_emporte_sa_discussion(cur, people):
    alice, _ = people
    exp, *_ = base_cv(cur, alice)
    as_user(cur, alice)
    cur.execute(SEND, (exp, "Ce que j'ai fait.", "keyboard"))
    cur.execute("delete from public.cv_line where id = %s", (exp,))
    cur.execute("select count(*) from public.cv_line_message")
    assert cur.fetchone() == (0,)
    cur.execute("select count(*) from public.cv_line_chat")
    assert cur.fetchone() == (0,)


# --- les Matériaux envoyés depuis Claude ------------------------------------------------------


def test_un_materiau_arrive_comme_source_et_relance_la_fiche(db, cur, people):
    alice, bob = people
    exp, *_ = base_cv(cur, alice)
    as_user(cur, alice)
    cur.execute(
        MATERIAL,
        (exp, "Résumé du dépôt nanosynex", "repo", "Pipeline Python, 14 modules, tests pytest."),
    )
    material = cur.fetchone()[0]
    cur.execute(
        "select author, via, kind, title from public.cv_line_message where id = %s", (material,)
    )
    assert cur.fetchone() == ("claude", "mcp", "repo", "Résumé du dépôt nanosynex")
    cur.execute("select status from public.cv_line_chat where line_id = %s", (exp,))
    assert cur.fetchone() == ("queued",)
    assert open_jobs(cur, alice, "cv_chat") == [("sdk", "queued")]
    refused(
        db,
        lambda c: (as_user(c, bob), c.execute(MATERIAL, (exp, "x", "text", "y"))),
        why="ligne inconnue",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute(MATERIAL, (exp, "x", "video", "y"))),
        why="nature",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute(MATERIAL, (exp, "x", "text", "y" * 20001))),
        why="20 000",
    )


# --- le Crible : le Jury sans offre, contre les Cibles ----------------------------------------


def targets(cur, user: str) -> None:
    as_user(cur, user)
    cur.execute(
        "insert into public.profile (user_id, headline, keywords) values (%s, %s, %s)",
        (user, "Stage SWE ou quant", ["C++", "low latency"]),
    )
    cur.execute(
        "insert into public.company_target (company, tier, position) values ('Jane Street', 1, 0)"
    )
    cur.execute(
        "insert into public.company_target (company, tier, position) values ('Optiver', 2, 1)"
    )


def test_le_crible_copie_le_cv_de_base_et_les_cibles(cur, people):
    alice, _ = people
    exp, bullet, project, skills = base_cv(cur, alice)
    targets(cur, alice)
    as_user(cur, alice)
    cur.execute(REVIEW)
    review = cur.fetchone()[0]
    cur.execute(
        "select scope, opportunity_id, jury_status, targets, base from public.cv_adaptation where id = %s",
        (review,),
    )
    scope, opp, status, wanted, base = cur.fetchone()
    assert (scope, opp, status) == ("base", None, "queued")
    assert wanted == {
        "headline": "Stage SWE ou quant",
        "keywords": ["C++", "low latency"],
        "companies": [{"company": "Jane Street", "tier": 1}, {"company": "Optiver", "tier": 2}],
    }
    assert [b["id"] for b in base] == [exp, bullet, project, skills]
    assert open_jobs(cur, alice, "cv_jury") == [("sdk", "queued")]
    # Un seul Crible par compte : relancer le refait (nouvelle copie, décisions effacées).
    as_user(cur, alice)
    cur.execute(
        "update public.cv_adaptation set decisions = %s where id = %s",
        (json.dumps({"o1": {"choice": "keep"}}), review),
    )
    cur.execute(REVIEW)
    assert cur.fetchone()[0] == review
    cur.execute("select decisions, jury_status from public.cv_adaptation where id = %s", (review,))
    assert cur.fetchone() == ({}, "queued")


def test_le_crible_sans_cibles_et_sans_cv(db, cur, people):
    alice, bob = people
    refused(db, lambda c: (as_user(c, alice), c.execute(REVIEW)), why="CV de base")
    base_cv(cur, bob)
    as_user(cur, bob)
    cur.execute(REVIEW)
    review = cur.fetchone()[0]
    cur.execute("select targets from public.cv_adaptation where id = %s", (review,))
    assert cur.fetchone() == ({"headline": "", "keywords": [], "companies": []},)


def test_le_crible_ne_touche_pas_aux_adaptations_d_une_offre(cur, people):
    alice, _ = people
    base_cv(cur, alice)
    as_admin(cur)
    cur.execute(
        "insert into public.opportunity (space, kind, title, company, url, dedupe_hash, source) "
        "values ('internship', 'internship', 'Intern', 'Acme', 'https://example.org/x', "
        "gen_random_uuid()::text, 'ats:greenhouse:acme') returning id"
    )
    opp = str(cur.fetchone()[0])
    as_user(cur, alice)
    cur.execute(JURY, (opp,))
    adapted = cur.fetchone()[0]
    cur.execute(REVIEW)
    review = cur.fetchone()[0]
    assert review != adapted
    cur.execute("select scope, count(*) from public.cv_adaptation group by scope order by scope")
    assert cur.fetchall() == [("base", 1), ("offer", 1)]


def test_une_adaptation_sans_offre_n_existe_que_comme_crible(db, cur, people):
    alice, _ = people
    as_admin(cur)
    refused(
        db,
        lambda c: (
            as_admin(c),
            c.execute(
                "insert into public.cv_adaptation (user_id, scope, opportunity_id) values (%s, 'offer', null)",
                (alice,),
            ),
        ),
        why="cv_adaptation_scope_offer",
    )


def test_le_worker_lit_les_cibles_mais_pas_l_en_tete(db, cur, people):
    alice, _ = people
    base_cv(cur, alice)
    targets(cur, alice)
    as_user(cur, alice)
    cur.execute(REVIEW)
    review = cur.fetchone()[0]
    as_service(cur)
    cur.execute("select scope, targets from public.cv_adaptation where id = %s", (review,))
    assert cur.fetchone()[0] == "base"
    refused(
        db,
        lambda c: (as_service(c), c.execute("select header from public.cv_adaptation")),
        why="permission denied",
    )


# --- la Révision : appliquer le Crible au CV de base, et revenir --------------------------------


def done_review(cur, user: str) -> tuple[str, list[str]]:
    ids = base_cv(cur, user)
    as_user(cur, user)
    cur.execute(REVIEW)
    review = cur.fetchone()[0]
    as_service(cur)
    cur.execute("update public.cv_adaptation set jury_status = 'done' where id = %s", (review,))
    return review, ids


def version(ids: list[str], **over) -> str:
    """La Version adaptée telle que l'écran l'envoie : chaque Ligne, sa place, son texte."""
    rows = [
        {
            "id": ids[0],
            "position": 0,
            "text": "NanoSynex — Software Engineering Intern",
            "removed": False,
        },
        {
            "id": ids[1],
            "position": 1,
            "text": "Built the Python data-acquisition pipeline",
            "removed": False,
        },
        {
            "id": ids[2],
            "position": 2,
            "text": "Simulateur de carnet d'ordres — C++",
            "removed": False,
        },
        {"id": ids[3], "position": 3, "text": "Languages: Python, C++, SQL", "removed": True},
    ]
    for row in rows:
        row.update(over.get(row["id"], {}))
    return json.dumps(rows)


def lines(cur, user: str) -> dict[str, tuple]:
    as_user(cur, user)
    cur.execute("select id::text, position, text, retired_at is not null from public.cv_line")
    return {r[0]: r[1:] for r in cur.fetchall()}


def test_appliquer_le_crible_change_le_cv_de_base_et_garde_la_trace(cur, people):
    alice, _ = people
    review, ids = done_review(cur, alice)
    as_user(cur, alice)
    cur.execute(APPLY, (review, version(ids)))
    revision = cur.fetchone()[0]
    now = lines(cur, alice)
    assert now[ids[1]] == (1, "Built the Python data-acquisition pipeline", False)
    # Retirée, jamais supprimée : sa Fiche et sa Discussion restent (« hors du CV actuel »).
    assert now[ids[3]] == (3, "Languages: Python, C++, SQL", True)
    cur.execute(
        "select changed, reverted_at, adaptation_id::text from public.cv_base_revision where id = %s",
        (revision,),
    )
    assert cur.fetchone() == (2, None, review)
    cur.execute("select applied_at is not null from public.cv_adaptation where id = %s", (review,))
    assert cur.fetchone() == (True,)


def test_revenir_en_arriere_sans_ecraser_ce_qui_a_change_depuis(cur, people):
    alice, _ = people
    review, ids = done_review(cur, alice)
    as_user(cur, alice)
    cur.execute(APPLY, (review, version(ids, **{ids[2]: {"text": "Order-book simulator in C++"}})))
    revision = cur.fetchone()[0]
    # Après l'application, la personne retouche une des lignes changées.
    cur.execute(
        "update public.cv_line set text = 'Order-book simulator (C++20)' where id = %s", (ids[2],)
    )
    cur.execute(REVERT, (revision,))
    assert cur.fetchone()[0] == {"restored": 2, "kept": 1}
    now = lines(cur, alice)
    assert now[ids[1]] == (1, "Built the acquisition pipeline in Python", False)
    assert now[ids[3]] == (3, "Languages: Python, C++, SQL", False)
    assert now[ids[2]] == (2, "Order-book simulator (C++20)", False)
    cur.execute(
        "select reverted_at is not null from public.cv_base_revision where id = %s", (revision,)
    )
    assert cur.fetchone() == (True,)


def test_une_revision_ne_se_defait_qu_une_fois(db, cur, people):
    alice, _ = people
    review, ids = done_review(cur, alice)
    as_user(cur, alice)
    cur.execute(APPLY, (review, version(ids)))
    revision = cur.fetchone()[0]
    cur.execute(REVERT, (revision,))
    refused(db, lambda c: (as_user(c, alice), c.execute(REVERT, (revision,))), why="déjà défaite")


def test_on_n_applique_pas_un_crible_lu_sur_un_autre_cv(db, cur, people):
    alice, _ = people
    review, ids = done_review(cur, alice)
    as_user(cur, alice)
    cur.execute(
        "update public.cv_line set text = 'Changé depuis le crible' where id = %s", (ids[2],)
    )
    refused(
        db, lambda c: (as_user(c, alice), c.execute(APPLY, (review, version(ids)))), why="a changé"
    )


def test_un_crible_ne_s_applique_qu_une_fois_tant_qu_il_n_est_pas_defait(db, cur, people):
    alice, _ = people
    review, ids = done_review(cur, alice)
    keep_all = version(ids, **{ids[1]: {"text": "Built the acquisition pipeline in Python"}, ids[3]: {"removed": False}})
    as_user(cur, alice)
    cur.execute(APPLY, (review, keep_all))  # rien de changé : une Révision vide, mais appliqué
    revision = cur.fetchone()[0]
    refused(db, lambda c: (as_user(c, alice), c.execute(APPLY, (review, keep_all))), why="déjà appliqué")
    cur.execute(REVERT, (revision,))
    cur.execute("select applied_at from public.cv_adaptation where id = %s", (review,))
    assert cur.fetchone() == (None,)  # redevenu « à appliquer »
    cur.execute(APPLY, (review, keep_all))  # défait : il se rejoue
    assert cur.fetchone()[0] != revision


def test_un_jury_relance_apres_application_s_applique_a_son_tour(cur, people):
    alice, _ = people
    review, ids = done_review(cur, alice)
    as_user(cur, alice)
    cur.execute(APPLY, (review, version(ids)))
    first = cur.fetchone()[0]
    cur.execute(REVIEW)  # relu sur le CV d'après : même Crible, remis à décider
    assert cur.fetchone()[0] == review
    as_service(cur)
    cur.execute("update public.cv_adaptation set jury_status = 'done' where id = %s", (review,))
    as_user(cur, alice)
    plan = json.loads(version(ids, **{ids[2]: {"text": "Order-book simulator in C++"}}))
    plan = [r for r in plan if r["id"] != ids[3]]  # sortie au premier passage, plus lue
    cur.execute(APPLY, (review, json.dumps(plan)))
    second = cur.fetchone()[0]
    assert second != first
    assert lines(cur, alice)[ids[2]] == (2, "Order-book simulator in C++", False)


def test_un_deplacement_compte_et_se_defait(cur, people):
    alice, _ = people
    review, ids = done_review(cur, alice)
    moved = version(
        ids,
        **{
            ids[1]: {"text": "Built the acquisition pipeline in Python"},
            ids[2]: {"position": 3},
            ids[3]: {"position": 2, "removed": False},
        },
    )
    as_user(cur, alice)
    cur.execute(APPLY, (review, moved))
    revision = cur.fetchone()[0]
    cur.execute("select changed from public.cv_base_revision where id = %s", (revision,))
    assert cur.fetchone() == (2,)
    assert lines(cur, alice)[ids[2]][0] == 3
    cur.execute(REVERT, (revision,))
    assert cur.fetchone()[0] == {"restored": 2, "kept": 0}
    assert lines(cur, alice)[ids[2]][0] == 2


def test_on_n_applique_pas_un_crible_sur_un_cv_reordonne_depuis(db, cur, people):
    alice, _ = people
    review, ids = done_review(cur, alice)
    as_user(cur, alice)
    cur.execute("update public.cv_line set position = 9 where id = %s", (ids[2],))
    refused(db, lambda c: (as_user(c, alice), c.execute(APPLY, (review, version(ids)))), why="a changé")


def test_on_n_applique_que_son_crible_et_toutes_ses_lignes(db, cur, people):
    alice, bob = people
    review, ids = done_review(cur, alice)
    refused(
        db,
        lambda c: (as_user(c, bob), c.execute(APPLY, (review, version(ids)))),
        why="crible inconnu",
    )
    partial = json.dumps(json.loads(version(ids))[:2])
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute(APPLY, (review, partial))),
        why="toutes les lignes",
    )
    empty_text = version(ids, **{ids[0]: {"text": "  "}})
    refused(db, lambda c: (as_user(c, alice), c.execute(APPLY, (review, empty_text))), why="vide")
    as_user(cur, bob)
    cur.execute("select count(*) from public.cv_base_revision")
    assert cur.fetchone() == (0,)


def test_une_revision_ne_s_ecrit_que_par_la_rpc(db, cur, people):
    alice, _ = people
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute("insert into public.cv_base_revision (before, after) values ('[]', '[]')"),
        ),
        why="permission denied",
    )


def test_sans_abonnement_ni_crible_ni_application(db, cur, people):
    _, bob = people
    review, ids = done_review(cur, bob)
    paywall(cur, True)
    refused(db, lambda c: (as_user(c, bob), c.execute(REVIEW)), why="Abonnement")
    refused(
        db, lambda c: (as_user(c, bob), c.execute(APPLY, (review, version(ids)))), why="Abonnement"
    )
    paywall(cur, False)


# --- la migration --------------------------------------------------------------------------


def test_la_migration_se_rejoue_et_se_retire(cur):
    as_admin(cur)
    cur.execute(MIGRATION.read_text())
    cur.execute(ROLLBACK.read_text())
    cur.execute(
        "select to_regclass('public.cv_line_message'), to_regclass('public.cv_base_revision')"
    )
    assert cur.fetchone() == (None, None)
    cur.execute(
        "select count(*) from information_schema.columns where table_name = 'cv_adaptation' "
        "and column_name in ('scope', 'targets', 'applied_at')"
    )
    assert cur.fetchone() == (0,)
    cur.execute(MIGRATION.read_text())
    cur.execute("select to_regclass('public.cv_line_message') is not null")
    assert cur.fetchone() == (True,)
