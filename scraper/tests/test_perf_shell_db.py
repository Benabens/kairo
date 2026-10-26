"""Migration 190 (vitesse du shell, chantier perf-2610) contre une base où toutes les migrations
sont appliquées (tests/pg/embedded.sh). Ignorés sans KAIRO_TEST_DB_URL.

    ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
        uv run pytest tests/test_perf_shell_db.py -q

`reseau_network_opportunities` réécrite doit rendre EXACTEMENT les lignes de la 032 pour tout
compte (propriétaire, autre compte, sans session, sans abonnement) : on garde l'ancien corps à
côté, dans un schéma jetable, et on compare sur un monde tiré au sort. Une seule transaction
annulée à la fin : la base ressort intacte.
"""

from __future__ import annotations

import os
import random
import re
import uuid
from pathlib import Path

import pytest

from tests.pgtenancy import (
    OWNER_ID,
    add_offer,
    as_admin,
    as_anon,
    as_owner,
    as_user,
    make_user,
    note,
)

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

ROOT = Path(__file__).resolve().parents[2] / "supabase"
MIGRATION = ROOT / "migrations/190_perf_shell.sql"
ROLLBACK = ROOT / "rollback/190_perf_shell_down.sql"

# Des graphies d'une même entreprise (même clé : accents, casse, ponctuation, espaces) et d'autres.
COMPANIES = [
    "Société Générale",
    "Societe Generale",
    "SOCIÉTÉ GÉNÉRALE",
    "Société  Générale",
    "société-générale",
    "SG",
    "Pictet & Cie",
    "pictet - cie",
    "Jane Street",
    "JANE-STREET",
    "Citadel",
    "Citadel Securities",
    "Ørsted",
    "Orsted",
    "",
    "   ",
    "Acme",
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
def cur(db):
    cur = db.cursor()
    as_admin(cur)
    cur.execute("select to_regprocedure('public.reseau_network_hits()') is not null")
    if not cur.fetchone()[0]:
        pytest.fail("migration 190 non appliquée : reseau_network_hits absente")
    return cur


def old_body(cur) -> None:
    """Le corps de la 032 (celui du retour arrière), sous un autre nom, appelable par un compte."""
    sql = ROLLBACK.read_text(encoding="utf-8")
    body = re.search(
        r"create or replace function public\.reseau_network_opportunities\(\).*?\$\$;", sql, re.S
    ).group(0)
    cur.execute("create schema perf_old")
    cur.execute(body.replace("public.reseau_network_opportunities()", "perf_old.network_032()"))
    cur.execute("grant usage on schema perf_old to authenticated, anon")
    cur.execute("grant execute on function perf_old.network_032() to authenticated")


def rows(cur, fn: str) -> list[tuple]:
    cur.execute(
        f"select opportunity_id::text, person_id::text, organization_id::text, organization_name, "
        f"relation_kind from {fn}"
    )
    return cur.fetchall()


def network_world(cur, seed: int) -> dict:
    """Deux comptes avec un Réseau (organisations, alias, personnes, liens) et un catalogue tiré
    au sort : offres réservées au propriétaire, offres privées de chacun, retirées, échéances
    passées, notes de chaque compte (0, vide, basse, haute)."""
    rnd = random.Random(seed)
    other = make_user(cur, f"autre-{seed}@example.org")
    accounts = [(OWNER_ID, as_owner), (other, lambda c: as_user(c, other))]
    for _user, become in accounts:
        become(cur)
        for name in ("Société Générale", "Pictet & Cie", "Jane Street", "Ørsted"):
            if rnd.random() < 0.8:
                cur.execute(
                    "insert into reseau.organization (name) values (%s) returning id", (name,)
                )
                org = cur.fetchone()[0]
                if name == "Jane Street" and rnd.random() < 0.7:
                    # Un alias explicite de plus (ce que relie la personne) : « Citadel » n'en
                    # est jamais un par ressemblance, seulement s'il est écrit.
                    cur.execute(
                        "insert into reseau.organization_alias (organization_id, owner_id, alias) "
                        "values (%s, auth.uid(), 'Citadel')",
                        (org,),
                    )
                for k in range(rnd.randint(0, 3)):
                    cur.execute(
                        "insert into reseau.person (slug, first_name) values (%s, %s) returning id",
                        (f"p-{uuid.uuid4().hex[:10]}", f"Prénom {k}"),
                    )
                    person = cur.fetchone()[0]
                    cur.execute(
                        "insert into reseau.person_organization (person_id, org_id, relation_kind) "
                        "values (%s, %s, %s)",
                        (
                            person,
                            org,
                            rnd.choice(["current", "intern", "past", "knows_someone", None]),
                        ),
                    )
    as_admin(cur)
    for _ in range(140):
        cols: dict = {}
        if rnd.random() < 0.2:
            cols["owner_only"] = True
        if rnd.random() < 0.12:
            cols["added_by"] = rnd.choice([OWNER_ID, other])
        if rnd.random() < 0.15:
            cols["expired_at"] = "2026-10-01T00:00:00Z"
            cols["expired_reason"] = "http_gone"
        roll = rnd.random()
        if roll < 0.2:
            cols["deadline"] = "2020-01-01"
        elif roll < 0.5:
            cols["deadline"] = "2999-01-01"
        opp = add_offer(cur, company=rnd.choice(COMPANIES), **cols)
        for user, _ in accounts:
            score = rnd.choice([None, None, 0, 35, 72, 91])
            if score is not None or rnd.random() < 0.3:
                note(cur, user, opp, score)
    return {"other": other}


@pytest.mark.parametrize("seed", [1, 2, 3, 4])
def test_meme_lignes_que_la_032_pour_chaque_compte(cur, seed):
    world = network_world(cur, seed)
    old_body(cur)
    for paywall in (False, True):
        as_admin(cur)
        cur.execute("update public.kairo_config set paywall = %s where true", (paywall,))
        for become in (as_owner, lambda c: as_user(c, world["other"])):
            become(cur)
            before, after = (
                rows(cur, "perf_old.network_032()"),
                rows(cur, "public.reseau_network_opportunities()"),
            )
            assert after == before
        # Sans session : rien, des deux côtés.
        as_user(cur, str(uuid.uuid4()))
        assert (
            rows(cur, "public.reseau_network_opportunities()")
            == rows(cur, "perf_old.network_032()")
            == []
        )
    # Le monde produit bien des liens à comparer (sinon le test ne prouverait rien).
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = false where true")
    as_owner(cur)
    assert rows(cur, "public.reseau_network_opportunities()")


def test_l_aide_ne_rend_ni_les_sources_reservees_ni_les_offres_privees_d_un_autre(cur):
    other = make_user(cur, "autre@example.org")
    as_user(cur, other)
    cur.execute("insert into reseau.organization (name) values ('Jane Street')")
    as_admin(cur)
    public = add_offer(cur, company="Jane Street")
    reserved = add_offer(cur, company="JANE STREET", owner_only=True)
    owners_private = add_offer(cur, company="Jane-Street", added_by=OWNER_ID)
    own_private = add_offer(cur, company="jane street", added_by=other)
    as_user(cur, other)
    cur.execute("select opportunity_id::text from public.reseau_network_hits()")
    assert {r[0] for r in cur.fetchall()} == {public, own_private}
    # Le propriétaire avec le même alias voit les sources réservées et SES offres privées.
    as_owner(cur)
    cur.execute("insert into reseau.organization (name) values ('Jane Street')")
    cur.execute("select opportunity_id::text from public.reseau_network_hits()")
    assert {r[0] for r in cur.fetchall()} == {public, reserved, owners_private}


def test_l_aide_est_vide_sans_abonnement_et_refusee_a_un_visiteur(db, cur):
    other = make_user(cur, "sans-abonnement@example.org")
    as_user(cur, other)
    cur.execute("insert into reseau.organization (name) values ('Pictet & Cie')")
    as_admin(cur)
    add_offer(cur, company="Pictet & Cie")
    cur.execute("update public.kairo_config set paywall = true where true")
    as_user(cur, other)
    cur.execute("select count(*) from public.reseau_network_hits()")
    assert cur.fetchone()[0] == 0
    import psycopg

    cur.execute("savepoint s")
    as_anon(cur)
    with pytest.raises(psycopg.Error, match="permission denied"):
        cur.execute("select * from public.reseau_network_hits()")
    cur.execute("rollback to savepoint s")


def test_la_cle_de_chaque_offre_est_sondee_dans_l_index(cur):
    """Le corps de l'aide (aux droits de son propriétaire) passe par l'index complet de la 190."""
    as_owner(cur)
    cur.execute("insert into reseau.organization (name) values ('Ørsted')")
    as_admin(cur)
    for i in range(1500):
        add_offer(cur, company=f"Entreprise {i}")
    cur.execute("analyze public.opportunity")
    cur.execute(
        "select set_config('request.jwt.claims', json_build_object('sub', %s::text, 'role', "
        "'authenticated')::text, true)",
        (OWNER_ID,),
    )
    cur.execute(
        "explain select o.id from reseau.organization_alias a "
        "join public.opportunity o on public.company_key(o.company) = a.match_key "
        "where a.owner_id = (select auth.uid()) and a.match_key <> ''"
    )
    plan = "\n".join(r[0] for r in cur.fetchall())
    assert "opportunity_company_key_all_idx" in plan, plan


def test_inbox_view_trie_en_memoire_et_mon_cv_admet_paywall(cur):
    cur.execute("select proconfig from pg_proc where oid = 'public.inbox_view'::regproc")
    assert "work_mem=16MB" in cur.fetchone()[0]
    cur.execute(
        "select pg_get_constraintdef(oid) from pg_constraint "
        "where conname = 'cv_line_proposal_error_check'"
    )
    assert "'paywall'" in cur.fetchone()[0]


def test_retour_arriere_puis_migration_rejouee(cur):
    network_world(cur, 7)
    as_owner(cur)
    expected = rows(cur, "public.reseau_network_opportunities()")
    as_admin(cur)
    cur.execute(ROLLBACK.read_text(encoding="utf-8"))
    cur.execute("select to_regprocedure('public.reseau_network_hits()') is null")
    assert cur.fetchone()[0]
    as_owner(cur)
    assert rows(cur, "public.reseau_network_opportunities()") == expected
    as_admin(cur)
    migration = MIGRATION.read_text(encoding="utf-8")
    cur.execute(migration)
    cur.execute(migration)  # rejouable
    as_owner(cur)
    assert rows(cur, "public.reseau_network_opportunities()") == expected
