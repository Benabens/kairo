"""Tests SQL des leviers (migration 185) : ce que la personne fait, en dehors de ses candidatures,
pour renforcer son dossier — compétitions, recherche, préparation de tests, projets, cours.

Une table par compte : chacun n'y lit et n'y écrit que ses lignes ; un visiteur sans session n'y
a pas accès, un worker non plus (aucun n'en a besoin). Un levier lié l'est à une offre que le
compte VOIT ou à un entretien DU MÊME compte, jamais aux deux ; ses candidatures « sert pour »
sont les siennes. Une suggestion n'entre qu'une fois par compte. 200 leviers au plus.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_levier_db.py -q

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
MIGRATION = SQL / "migrations/185_levier.sql"
ROLLBACK = SQL / "rollback/185_levier_down.sql"

# Ce que fait l'app (app/src/lib/leviers/db.ts) : l'identifiant vient de l'app.
ADD = (
    "insert into public.levier (kind, title, status, next_day, next_what) "
    "values (%s, %s, %s, %s, %s) returning id"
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
    cur.execute("select to_regclass('public.levier') is not null")
    if not cur.fetchone()[0]:
        pytest.skip("migration 185 non appliquée à cette base")
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def add(
    cur,
    kind="competition",
    title="Concours Nordlys",
    status="doing",
    day="2026-11-12",
    what="Fin du round 2",
) -> str:
    cur.execute(ADD, (kind, title, status, day, what))
    return cur.fetchone()[0]


def put(cur, **cols) -> str:
    """Un levier écrit sous le jeton courant, colonnes données (le reste : défauts de la base)."""
    cols = {"kind": "competition", "title": "Défi", **cols}
    names = ", ".join(cols)
    marks = ", ".join(["%s"] * len(cols))
    cur.execute(
        f"insert into public.levier ({names}) values ({marks}) returning id", list(cols.values())
    )
    return cur.fetchone()[0]


def offer(cur, *, owner_only: bool = False, kind: str = "hackathon") -> str:
    """Une offre du catalogue (posée comme le scraper) ; `owner_only` = réservée au propriétaire."""
    as_admin(cur)
    cur.execute(
        "insert into public.opportunity (dedupe_hash, space, kind, title, company, source) "
        "values ('levier-' || gen_random_uuid(), %s, %s, 'Défi Nordlys', 'Nordlys', "
        "%s) returning id",
        ("internship" if kind == "internship" else "program", kind, "custom:test"),
    )
    opp = cur.fetchone()[0]
    if owner_only:
        cur.execute("update public.opportunity set owner_only = true where id = %s", (opp,))
    return opp


def application_of(cur, user_id: str) -> str:
    opp = offer(cur, kind="internship")
    cur.execute(
        "insert into public.application (user_id, opportunity_id, status) "
        "values (%s, %s, 'applied') returning id",
        (user_id, opp),
    )
    return cur.fetchone()[0]


def interview_of(cur, user_id: str) -> str:
    as_user(cur, user_id)
    cur.execute(
        "insert into public.interview (company, kind) "
        "values ('Nordlys Capital', 'online_test') returning id"
    )
    return cur.fetchone()[0]


# --- chacun chez soi --------------------------------------------------------------------


def test_chacun_ne_voit_et_ne_touche_que_ses_leviers(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    mine = add(cur)
    as_user(cur, bob)
    add(cur, kind="test_prep", title="Calcul mental", status="todo", day=None, what=None)
    cur.execute("select title from public.levier")
    assert cur.fetchall() == [("Calcul mental",)]
    cur.execute("update public.levier set status = 'done' where id = %s", (mine,))
    assert cur.rowcount == 0
    cur.execute("delete from public.levier where id = %s", (mine,))
    assert cur.rowcount == 0
    as_user(cur, alice)
    cur.execute("select status from public.levier where id = %s", (mine,))
    assert cur.fetchone() == ("doing",)


def test_on_n_ecrit_pas_pour_un_autre_compte(db, people):
    alice, bob = people
    as_user(db.cursor(), alice)
    refused(
        db,
        lambda c: c.execute(
            "insert into public.levier (user_id, kind, title) values (%s, 'project', 'Bot')", (bob,)
        ),
        why="row-level security",
    )


def test_ni_visiteur_ni_worker(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    add(cur)
    as_anon(db.cursor())
    refused(db, lambda c: c.execute("select * from public.levier"), why="permission denied")
    as_service(db.cursor(), alice)
    refused(db, lambda c: c.execute("select * from public.levier"), why="permission denied")


# --- forme ------------------------------------------------------------------------------


def test_type_etat_titre_et_lien_sont_tenus(db, people):
    alice, _ = people
    as_user(db.cursor(), alice)
    refused(db, lambda c: add(c, kind="hobby"), why="levier_kind_check")
    refused(db, lambda c: add(c, status="paused"), why="levier_status_check")
    refused(db, lambda c: add(c, title="   "), why="levier_title_check")
    refused(db, lambda c: add(c, what=" "), why="levier_next_what_check")
    refused(
        db,
        lambda c: put(c, kind="project", link="javascript:alert(1)"),
        why="levier_link_check",
    )
    cur = db.cursor()
    lev = put(cur, kind="project", link="https://example.org/bot")
    cur.execute(
        "select status, for_companies, for_applications from public.levier where id = %s", (lev,)
    )
    assert cur.fetchone() == ("todo", [], [])


def test_sert_pour_des_entreprises_nommees(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    lev = put(cur, for_companies=["Nordlys Capital", "Fjord Trading"])
    cur.execute("select for_companies from public.levier where id = %s", (lev,))
    assert cur.fetchone()[0] == ["Nordlys Capital", "Fjord Trading"]
    refused(
        db,
        lambda c: put(c, for_companies=["  "]),
        why="levier_for_companies_check",
    )
    refused(
        db,
        lambda c: put(c, for_companies=[f"Entreprise {i}" for i in range(21)]),
        why="levier_for_companies_check",
    )


# --- liens --------------------------------------------------------------------------------


def test_lie_a_une_offre_que_le_compte_voit(db, people):
    alice, _ = people
    cur = db.cursor()
    hackathon = offer(cur)
    reserved = offer(cur, owner_only=True)
    as_user(cur, alice)
    assert put(cur, opportunity_id=hackathon)
    refused(
        db,
        lambda c: put(c, opportunity_id=reserved),
        why="offre introuvable",
    )


def test_lie_a_un_entretien_du_meme_compte_seulement(db, people):
    alice, bob = people
    cur = db.cursor()
    hers = interview_of(cur, alice)
    his = interview_of(cur, bob)
    as_user(cur, alice)
    lev = put(cur, kind="test_prep", interview_id=hers)
    refused(
        db,
        lambda c: put(c, kind="test_prep", interview_id=his),
        why="levier_interview_fk",
    )
    # L'entretien supprimé : le levier reste, sans lien.
    cur.execute("delete from public.interview where id = %s", (hers,))
    cur.execute("select interview_id, user_id::text from public.levier where id = %s", (lev,))
    assert cur.fetchone() == (None, alice)


def test_un_seul_lien_kairo(db, people):
    alice, _ = people
    cur = db.cursor()
    hackathon = offer(cur)
    interview = interview_of(cur, alice)
    as_user(cur, alice)
    refused(
        db,
        lambda c: put(c, opportunity_id=hackathon, interview_id=interview),
        why="levier_one_link",
    )


def test_sert_pour_ses_candidatures_seulement(db, people):
    alice, bob = people
    cur = db.cursor()
    hers = application_of(cur, alice)
    his = application_of(cur, bob)
    as_user(cur, alice)
    lev = put(cur, kind="test_prep", for_applications=[hers])
    refused(
        db,
        lambda c: c.execute(
            "update public.levier set for_applications = %s where id = %s", ([hers, his], lev)
        ),
        why="candidature d'un autre compte",
    )
    # La candidature supprimée : le levier se modifie encore (seuls les ajouts sont vérifiés).
    as_admin(cur)
    cur.execute("delete from public.application where id = %s", (hers,))
    as_user(cur, alice)
    cur.execute("update public.levier set status = 'done' where id = %s", (lev,))
    assert cur.rowcount == 1


# --- l'écriture de l'app : upsert -------------------------------------------------------


def upsert(cur, lev_id: str, **cols) -> None:
    """Ce qu'envoie l'app (`writeLevier`, PostgREST) : insert … on conflict (id) do update."""
    cols = {"id": lev_id, "kind": "competition", "title": "Défi", **cols}
    names = ", ".join(cols)
    marks = ", ".join(["%s"] * len(cols))
    sets = ", ".join(f"{c} = excluded.{c}" for c in cols if c != "id")
    cur.execute(
        f"insert into public.levier ({names}) values ({marks}) "
        f"on conflict (id) do update set {sets}",
        list(cols.values()),
    )


def test_l_upsert_modifie_un_levier_au_plafond(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(
        "insert into public.levier (kind, title) "
        "select 'project', 'Projet ' || i from generate_series(1, 200) i"
    )
    cur.execute("select id from public.levier limit 1")
    lev = cur.fetchone()[0]
    upsert(cur, lev, kind="project", title="Projet modifié", status="done")
    cur.execute("select title, status from public.levier where id = %s", (lev,))
    assert cur.fetchone() == ("Projet modifié", "done")
    refused(db, lambda c: upsert(c, "00000000-0000-4000-8000-0000000000ff"), why="levier_cap")


def test_l_upsert_garde_une_candidature_supprimee_et_refuse_celle_d_un_autre(db, people):
    alice, bob = people
    cur = db.cursor()
    hers = application_of(cur, alice)
    his = application_of(cur, bob)
    as_user(cur, alice)
    lev = put(cur, kind="test_prep", for_applications=[hers])
    as_admin(cur)
    cur.execute("delete from public.application where id = %s", (hers,))
    as_user(cur, alice)
    # L'id supprimé reste dans la liste que l'app renvoie : la modification passe.
    upsert(cur, lev, kind="test_prep", status="done", for_applications=[hers])
    cur.execute("select status from public.levier where id = %s", (lev,))
    assert cur.fetchone() == ("done",)
    refused(
        db,
        lambda c: upsert(c, lev, kind="test_prep", for_applications=[hers, his]),
        why="candidature d'un autre compte",
    )


def test_l_upsert_garde_une_offre_fermee_depuis(db, people):
    alice, _ = people
    cur = db.cursor()
    hackathon = offer(cur)
    as_user(cur, alice)
    lev = put(cur, opportunity_id=hackathon)
    as_admin(cur)
    cur.execute("update public.opportunity set owner_only = true where id = %s", (hackathon,))
    as_user(cur, alice)
    upsert(cur, lev, opportunity_id=hackathon, status="doing")
    cur.execute("select status from public.levier where id = %s", (lev,))
    assert cur.fetchone() == ("doing",)


def test_on_ne_reecrit_pas_le_levier_d_un_autre_par_upsert(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    lev = put(cur, title="À Alice")
    as_user(cur, bob)
    refused(db, lambda c: upsert(c, lev, title="Volé"), why="row-level security")


# --- suggestions, plafond, paywall --------------------------------------------------------


def test_une_suggestion_une_fois_par_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    for user in (alice, bob):
        as_user(cur, user)
        put(cur, title="Prosperity", suggestion="imc-prosperity")
    as_user(cur, alice)
    refused(
        db,
        lambda c: put(c, title="Encore", suggestion="imc-prosperity"),
        why="levier_suggestion_unique",
    )
    refused(
        db,
        lambda c: put(c, suggestion="Pas Une Clé"),
        why="levier_suggestion_check",
    )


def test_deux_cents_leviers_au_plus(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute(
        "insert into public.levier (kind, title) "
        "select 'project', 'Projet ' || i from generate_series(1, 200) i"
    )
    refused(db, lambda c: add(c), why="levier_cap")


def test_le_paywall_ferme_les_leviers(db, people):
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "select 1 from pg_policies where schemaname = 'public' and tablename = 'levier' "
        "and policyname = 'paywall' and permissive = 'RESTRICTIVE'"
    )
    assert cur.fetchone()
    as_user(cur, alice)
    add(cur)
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    as_user(cur, alice)
    cur.execute("select count(*) from public.levier")
    assert cur.fetchone() == (0,)


# --- rejouable, réversible ----------------------------------------------------------------


def test_rejouable_puis_retour_arriere(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    add(cur)
    as_admin(cur)
    cur.execute(MIGRATION.read_text())
    cur.execute("select count(*) from public.levier")
    assert cur.fetchone() == (1,)
    cur.execute(ROLLBACK.read_text())
    cur.execute("select to_regclass('public.levier')")
    assert cur.fetchone() == (None,)
