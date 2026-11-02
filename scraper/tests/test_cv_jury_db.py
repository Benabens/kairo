"""Tests SQL — « Mon CV » adapté à une offre (migration 179) : l'Adaptation, son Jury, la
Demande en plus, et le PDF adapté dans le stockage privé.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_cv_jury_db.py -q

Deux comptes, sous les rôles et les claims que pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL
(jamais la prod). Le CV et les offres sont fictifs.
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
MIGRATION = SQL / "migrations/179_cv_jury.sql"
ROLLBACK = SQL / "rollback/179_cv_jury_down.sql"
# Les migrations qui dépendent de la 179 se retirent avant elle (ordre inverse).
LATER_ROLLBACKS = [SQL / "rollback/198_cv_discussion_down.sql"]

ADD = "insert into public.cv_line (position, kind, section, text) values (%s, %s, %s, %s) returning id"
JURY = "select public.cv_jury_request(%s)::text"
MORE = "select public.cv_jury_request_more(%s, %s)"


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
    cur.execute("select to_regclass('public.cv_adaptation') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("migration 179 non appliquée à cette base")
    return cur


@pytest.fixture
def people(cur) -> tuple[str, str]:
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def offer(cur, *, owner_only: bool = False, title: str = "Technology Developer Intern") -> str:
    """Une offre du catalogue partagé (comme le scan)."""
    as_admin(cur)
    cur.execute(
        "insert into public.opportunity (space, kind, title, company, url, dedupe_hash, source) "
        "values ('internship', 'internship', %s, 'Nordlys Bank', "
        "'https://example.org/' || gen_random_uuid(), gen_random_uuid()::text, 'ats:greenhouse:nordlys') "
        "returning id",
        (title,),
    )
    opp = str(cur.fetchone()[0])
    # La 070 pose le drapeau d'après la source au moment de l'insertion : on le force ensuite.
    cur.execute("update public.opportunity set owner_only = %s where id = %s", (owner_only, opp))
    return opp


def base_cv(cur, user_id: str) -> list[str]:
    """Un CV de base de trois lignes, écrit par la personne sous son jeton."""
    as_user(cur, user_id)
    ids = []
    for position, (kind, section, text) in enumerate(
        [
            ("education", "Education", "Université du Léman · Expected Graduation: 2028"),
            ("project", "Projects", "Simulateur de files d'attente — Python"),
            ("skills", "Skills", "Languages: Python, SQL"),
        ]
    ):
        cur.execute(ADD, (position, kind, section, text))
        ids.append(str(cur.fetchone()[0]))
    return ids


def adaptation(cur, user_id: str, opp: str) -> str:
    as_user(cur, user_id)
    cur.execute(JURY, (opp,))
    return cur.fetchone()[0]


# --- l'Adaptation : à son compte, sur une offre qu'il voit ---------------------------------


def test_chacun_ne_voit_et_ne_touche_que_ses_adaptations(db, cur, people):
    alice, bob = people
    opp = offer(cur)
    base_cv(cur, alice)
    base_cv(cur, bob)
    hers = adaptation(cur, alice, opp)
    adaptation(cur, bob, opp)  # la même offre, une Adaptation chacun

    as_user(cur, bob)
    cur.execute("select count(*) from public.cv_adaptation")
    assert cur.fetchone() == (1,)
    cur.execute("select 1 from public.cv_adaptation where id = %s", (hers,))
    assert cur.fetchone() is None
    cur.execute("update public.cv_adaptation set decisions = '{}' where id = %s", (hers,))
    assert cur.rowcount == 0
    cur.execute("delete from public.cv_adaptation where id = %s", (hers,))
    assert cur.rowcount == 0
    # Une Demande en plus sur l'Adaptation d'un autre : refusée comme inconnue.
    refused(
        db,
        lambda c: (as_user(c, bob), c.execute(MORE, (hers, "Remonte le projet"))),
        why="adaptation inconnue",
    )
    refused(
        db,
        lambda c: (as_anon(c), c.execute("select * from public.cv_adaptation")),
        why="permission denied",
    )
    refused(db, lambda c: (as_anon(c), c.execute(JURY, (opp,))), why="permission denied")


def test_l_adaptation_ne_se_cree_que_par_le_jury(db, cur, people):
    alice, _ = people
    opp = offer(cur)
    as_user(cur, alice)
    # Le CV de base est copié par la base, jamais fourni par l'écran.
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute(
                "insert into public.cv_adaptation (opportunity_id, base) values (%s, '[]')", (opp,)
            ),
        ),
        why="permission denied",
    )


def test_une_offre_reservee_au_proprietaire_n_est_pas_adaptable_par_un_autre(db, cur, people):
    alice, _ = people
    reserved = offer(cur, owner_only=True)
    base_cv(cur, alice)
    refused(db, lambda c: (as_user(c, alice), c.execute(JURY, (reserved,))), why="offre inconnue")
    # Le propriétaire, lui, la voit et l'adapte.
    as_owner(cur)
    cur.execute(ADD, (0, "project", "Projects", "Projet du propriétaire"))
    cur.execute(JURY, (reserved,))
    assert cur.fetchone()[0]


def test_sans_cv_de_base_pas_de_jury(db, cur, people):
    alice, _ = people
    opp = offer(cur)
    refused(db, lambda c: (as_user(c, alice), c.execute(JURY, (opp,))), why="CV de base")


# --- le CV de base, copié au moment du jury ------------------------------------------------


def test_le_jury_part_toujours_du_cv_de_base_actuel(cur, people):
    alice, _ = people
    opp = offer(cur)
    first, project, skills = base_cv(cur, alice)
    as_user(cur, alice)
    cur.execute("update public.cv_line set retired_at = now() where id = %s", (skills,))
    hers = adaptation(cur, alice, opp)
    cur.execute("select base, jury_status from public.cv_adaptation where id = %s", (hers,))
    base, status = cur.fetchone()
    assert [b["id"] for b in base] == [first, project]  # ni la ligne retirée, ni l'en-tête
    assert base[1] == {
        "id": project,
        "position": 1,
        "kind": "project",
        "section": "Projects",
        "parent_id": None,
        "text": "Simulateur de files d'attente — Python",
    }
    assert status == "queued"

    # La personne décide, écrit ses corrections ; puis son CV change et elle relance le jury.
    cur.execute(
        "update public.cv_adaptation set decisions = %s, manual = %s, header = %s where id = %s",
        (
            json.dumps({"o1": {"choice": "keep"}}),
            json.dumps([{"id": "m1", "action": "remove", "line": project}]),
            json.dumps({"name": "Alice Martin"}),
            hers,
        ),
    )
    as_service(cur)
    cur.execute(
        "update public.cv_adaptation set objections = %s, jury_status = 'done' where id = %s",
        (json.dumps([{"id": "o1"}]), hers),
    )
    as_user(cur, alice)
    cur.execute(
        "update public.cv_line set text = 'Simulateur de files — Python, SimPy' where id = %s",
        (project,),
    )
    again = adaptation(cur, alice, opp)
    assert again == hers  # une Adaptation par offre et par compte
    cur.execute(
        "select base->1->>'text', objections, decisions, manual, header, jury_status "
        "from public.cv_adaptation where id = %s",
        (hers,),
    )
    # Tout repart du CV de base actuel ; seul l'en-tête du PDF (ses coordonnées) est gardé.
    assert cur.fetchone() == (
        "Simulateur de files — Python, SimPy",
        [],
        {},
        [],
        {"name": "Alice Martin"},
        "queued",
    )


# --- qui écrit quoi -----------------------------------------------------------------------


def test_les_objections_sont_au_worker_les_decisions_a_la_personne(db, cur, people):
    alice, _ = people
    opp = offer(cur)
    base_cv(cur, alice)
    hers = adaptation(cur, alice, opp)
    for column, value in (
        ("objections", "'[]'::jsonb"),
        ("jury_status", "'done'"),
        ("request_corrections", "'[]'::jsonb"),
        ("request_status", "'done'"),
        ("base", "'[]'::jsonb"),
    ):
        refused(
            db,
            lambda c, column=column, value=value: (
                as_user(c, alice),
                c.execute(
                    f"update public.cv_adaptation set {column} = {value} where id = %s", (hers,)
                ),
            ),
            why="permission denied",
        )
    as_user(cur, alice)
    cur.execute(
        "update public.cv_adaptation set decisions = '{}', manual = '[]', header = '{}', "
        "pdf_at = now(), pdf_digest = 'abc' where id = %s",
        (hers,),
    )
    assert cur.rowcount == 1
    for column, value in (
        ("decisions", "'{}'::jsonb"),
        ("manual", "'[]'::jsonb"),
        ("header", "'{}'::jsonb"),
    ):
        refused(
            db,
            lambda c, column=column, value=value: (
                as_service(c),
                c.execute(
                    f"update public.cv_adaptation set {column} = {value} where id = %s", (hers,)
                ),
            ),
            why="permission denied",
        )


def test_formes_refusees(db, cur, people):
    alice, _ = people
    opp = offer(cur)
    base_cv(cur, alice)
    hers = adaptation(cur, alice, opp)
    bad = [
        ("decisions = '[]'", "cv_adaptation_decisions_check"),
        ("manual = '{}'", "cv_adaptation_manual_check"),
        ("header = '[]'", "cv_adaptation_header_check"),
        (f"header = '{json.dumps({'name': 'x' * 100_001})}'", "cv_adaptation_header_check"),
    ]
    for assignment, why in bad:
        refused(
            db,
            lambda c, assignment=assignment: (
                as_user(c, alice),
                c.execute(f"update public.cv_adaptation set {assignment} where id = %s", (hers,)),
            ),
            why=why,
        )


# --- la file : job `cv_jury` ---------------------------------------------------------------


def test_le_jury_ouvre_un_seul_job_au_bon_backend(cur, people):
    alice, _ = people
    first, second = offer(cur), offer(cur, title="Quant Developer Intern")
    base_cv(cur, alice)
    adaptation(cur, alice, first)
    adaptation(cur, alice, second)
    as_admin(cur)
    cur.execute(
        "select kind, backend, status, payload from public.llm_job where user_id = %s", (alice,)
    )
    # Un seul job ouvert par compte : il passe sur toutes ses Adaptations en attente.
    assert cur.fetchall() == [("cv_jury", "sdk", "queued", {})]

    reserved = offer(cur, owner_only=True)
    as_owner(cur)
    cur.execute(ADD, (0, "project", "Projects", "Projet du propriétaire"))
    cur.execute(JURY, (reserved,))
    as_admin(cur)
    cur.execute(
        "select backend from public.llm_job where user_id = %s and kind = 'cv_jury'", (OWNER_ID,)
    )
    assert cur.fetchone() == ("claude-cli",)


def jury_read(cur, adaptation_id: str) -> None:
    """Le worker a lu le jury de cette passe (comme llm_worker.py)."""
    as_service(cur)
    cur.execute(
        "update public.cv_adaptation set jury_status = 'done' where id = %s", (adaptation_id,)
    )


def hint(db, do) -> str:
    """L'indice d'une erreur de RPC : ce que l'écran lit (jamais la phrase en français)."""
    import psycopg

    with pytest.raises(psycopg.Error) as caught, db.transaction():
        do(db.cursor())
    return caught.value.diag.message_hint or ""


def test_la_demande_en_plus_suit_un_jury_lu(db, cur, people):
    alice, _ = people
    opp = offer(cur)
    base_cv(cur, alice)
    hers = adaptation(cur, alice, opp)
    # Jury en file, hors quota ou en échec : pas de demande (pas de jury, pas d'IA).
    for status in ("queued", "quota", "error"):
        as_service(cur)
        cur.execute(
            "update public.cv_adaptation set jury_status = %s where id = %s", (status, hers)
        )
        assert (
            hint(db, lambda c: (as_user(c, alice), c.execute(MORE, (hers, "Remonte le projet"))))
            == "cv_jury:jury_first"
        )


def test_les_erreurs_ont_un_indice_stable(db, cur, people):
    alice, _ = people
    reserved = offer(cur, owner_only=True)
    opp = offer(cur)
    assert hint(db, lambda c: (as_user(c, alice), c.execute(JURY, (opp,)))) == "cv_jury:base_empty"
    base_cv(cur, alice)
    assert (
        hint(db, lambda c: (as_user(c, alice), c.execute(JURY, (reserved,))))
        == "cv_jury:offer_unknown"
    )
    hers = adaptation(cur, alice, opp)
    jury_read(cur, hers)
    assert (
        hint(db, lambda c: (as_user(c, alice), c.execute(MORE, (hers, " "))))
        == "cv_jury:empty_request"
    )
    as_admin(cur)
    cur.execute("select max_hits from public.rate_limit_rule where scope = 'cv_pdf'")
    assert cur.fetchone() is not None


def test_la_demande_en_plus_deux_fois_par_passe(db, cur, people):
    alice, _ = people
    opp = offer(cur)
    base_cv(cur, alice)
    hers = adaptation(cur, alice, opp)
    jury_read(cur, hers)
    as_user(cur, alice)
    refused(db, lambda c: (as_user(c, alice), c.execute(MORE, (hers, "   "))), why="demande vide")
    cur.execute(MORE, (hers, "Remonte le simulateur, mets Jan 2028"))
    cur.execute(
        "select request, request_status, request_count from public.cv_adaptation where id = %s",
        (hers,),
    )
    assert cur.fetchone() == ("Remonte le simulateur, mets Jan 2028", "queued", 1)
    cur.execute(MORE, (hers, "Retire la ligne Skills"))
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute(MORE, (hers, "Encore une"))),
        why="relance le jury",
    )
    # Relancer le jury ouvre une nouvelle passe : deux demandes de nouveau.
    adaptation(cur, alice, opp)
    cur.execute(
        "select request, request_status, request_count from public.cv_adaptation where id = %s",
        (hers,),
    )
    assert cur.fetchone() == ("Retire la ligne Skills", None, 0)
    jury_read(cur, hers)
    as_user(cur, alice)
    cur.execute(MORE, (hers, "Encore une"))


def test_sans_abonnement_ni_jury_ni_demande(db, cur, people):
    """Kairo est payant (140) : les deux RPC passent outre la RLS, elles refusent elles-mêmes."""
    alice, bob = people
    opp = offer(cur)
    base_cv(cur, alice)
    base_cv(cur, bob)
    hers = adaptation(cur, alice, opp)
    jury_read(cur, hers)
    as_admin(cur)
    cur.execute(
        "insert into public.subscription (user_id, plan, status, current_period_end) "
        "values (%s, 'pro', 'active', now() + interval '20 days')",
        (alice,),
    )
    cur.execute("update public.kairo_config set paywall = true")
    assert hint(db, lambda c: (as_user(c, bob), c.execute(JURY, (opp,)))) == "cv_jury:paywall"
    as_admin(cur)
    cur.execute("select count(*) from public.cv_adaptation where user_id = %s", (bob,))
    assert cur.fetchone() == (0,)
    cur.execute("select count(*) from public.llm_job where user_id = %s", (bob,))
    assert cur.fetchone() == (0,)
    # Son adaptation d'avant reste à elle ; sans abonnement, plus de demande non plus.
    cur.execute("delete from public.subscription where user_id = %s", (alice,))
    assert (
        hint(db, lambda c: (as_user(c, alice), c.execute(MORE, (hers, "Remonte le simulateur"))))
        == "cv_jury:paywall"
    )
    # Abonnée de nouveau : tout repart.
    cur.execute(
        "insert into public.subscription (user_id, plan, status, current_period_end) "
        "values (%s, 'pro', 'active', now() + interval '20 days')",
        (alice,),
    )
    as_user(cur, alice)
    cur.execute(MORE, (hers, "Remonte le simulateur"))
    # Le garde-fou nommé de la 140 tient aussi la table (écritures des RPC en security definer).
    as_admin(cur)
    cur.execute(
        "select count(*) from pg_trigger where tgrelid = 'public.cv_adaptation'::regclass "
        "and tgname = 'paywall_guard' and not tgisinternal"
    )
    assert cur.fetchone() == (1,)
    # Le propriétaire passe sans abonnement.
    as_owner(cur)
    base_cv_owner = "insert into public.cv_line (position, kind, section, text) values (0, 'project', 'Projects', 'Kairo')"
    cur.execute(base_cv_owner)
    cur.execute(JURY, (opp,))


def test_la_cadence_est_bornee(db, cur, people):
    alice, _ = people
    opp = offer(cur)
    base_cv(cur, alice)
    as_admin(cur)
    cur.execute("select max_hits from public.rate_limit_rule where scope = 'cv_jury'")
    (limit,) = cur.fetchone()
    as_user(cur, alice)
    for _ in range(limit):
        cur.execute(JURY, (opp,))
    refused(db, lambda c: (as_user(c, alice), c.execute(JURY, (opp,))), why="trop de demandes")


# --- le PDF adapté, dans le stockage privé ----------------------------------------------------


def test_le_pdf_adapte_ne_se_depose_que_pour_sa_propre_adaptation(db, cur, people):
    alice, bob = people
    opp = offer(cur)
    base_cv(cur, alice)
    hers = adaptation(cur, alice, opp)
    put = "insert into storage.objects (bucket_id, name) values ('cv-adapted', %s)"
    as_user(cur, alice)
    cur.execute(put, (f"{alice}/{hers}.pdf",))
    cur.execute("select name from storage.objects where bucket_id = 'cv-adapted'")
    assert cur.fetchall() == [(f"{alice}/{hers}.pdf",)]
    # Un autre nom, ou le dossier d'un autre : refusé.
    for name in (f"{alice}/autre.pdf", f"{alice}/{hers}.png", f"{bob}/{hers}.pdf"):
        refused(
            db,
            lambda c, name=name: (as_user(c, alice), c.execute(put, (name,))),
            why="row-level security",
        )
    as_user(cur, bob)
    cur.execute("select count(*) from storage.objects where bucket_id = 'cv-adapted'")
    assert cur.fetchone() == (0,)
    cur.execute("delete from storage.objects where bucket_id = 'cv-adapted'")
    assert cur.rowcount == 0
    as_admin(cur)
    cur.execute("select public, allowed_mime_types from storage.buckets where id = 'cv-adapted'")
    assert cur.fetchone() == (False, ["application/pdf"])


# --- la migration se rejoue et se retire ------------------------------------------------------


def test_la_migration_se_rejoue_et_se_retire(cur, people):
    alice, _ = people
    opp = offer(cur)
    base_cv(cur, alice)
    adaptation(cur, alice, opp)
    as_admin(cur)
    cur.execute(MIGRATION.read_text())  # rejouée : rien ne casse, rien n'est perdu
    cur.execute("select count(*) from public.cv_adaptation")
    assert cur.fetchone() == (1,)
    cur.execute(
        "select pg_get_constraintdef(oid) from pg_constraint where conname = 'llm_job_kind_check'"
    )
    kinds = cur.fetchone()[0]
    assert "'cv_jury'" in kinds and "'cv_sheet'" in kinds
    for later in LATER_ROLLBACKS:
        cur.execute(later.read_text())
    cur.execute(ROLLBACK.read_text())
    cur.execute("select to_regclass('public.cv_adaptation')")
    assert cur.fetchone() == (None,)
    cur.execute(
        "select pg_get_constraintdef(oid) from pg_constraint where conname = 'llm_job_kind_check'"
    )
    assert "'cv_jury'" not in cur.fetchone()[0]
