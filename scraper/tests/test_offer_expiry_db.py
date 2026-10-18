"""Tests SQL des offres expirées (migration 125) — test réel du 17/10 : Pinely, Flow Traders,
IMC restaient en tête de l'Inbox alors que leurs annonces étaient retirées.

L'expiration est un FAIT de l'annonce (catalogue partagé) : elle vaut pour tous les comptes.
Une offre expirée n'est jamais supprimée : elle sort de l'Inbox (vue et compteurs), reste
lisible dans la fiche et au Pipeline avec sa raison. Seul un worker (service_role) l'écrit.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os
from datetime import date

import pytest

from tests.pgtenancy import add_offer, as_admin, as_service, as_user, make_user, note

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

TODAY = date(2026, 10, 17)


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    cur = conn.cursor()
    as_admin(cur)
    # La base de répétition peut porter des offres d'autres tests : on part d'un catalogue vide.
    cur.execute("delete from public.opportunity")
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def world(db):
    """Deux comptes, trois offres notées par chacun ; Pinely sera retirée."""
    cur = db.cursor()
    alice, bob = make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")
    pinely = add_offer(cur, "C++ Developer (Internship)", "Pinely", source="ats:ashby:pinely")
    flow = add_offer(cur, "Trading Intern", "Flow Traders", source="ats:greenhouse:flowtraders")
    jane = add_offer(cur, "Quant Intern", "Jane Street", source="ats:janestreet:open-roles")
    for user in (alice, bob):
        note(cur, user, pinely, 88)
        note(cur, user, flow, 86)
        note(cur, user, jane, 80)
    return {"alice": alice, "bob": bob, "pinely": pinely, "flow": flow, "jane": jane}


def expire(cur, offer: str, reason: str = "not_found_page", evidence: str = "page vide") -> None:
    as_service(cur)
    cur.execute(
        "update public.opportunity set expired_at = now(), expired_reason = %s, "
        "expired_evidence = %s where id = %s",
        (reason, evidence, offer),
    )
    assert cur.rowcount == 1


def inbox_ids(cur, user: str) -> list[str]:
    as_user(cur, user)
    cur.execute(
        "select jsonb_path_query_array(public.inbox_view('internship', %s, now()), '$.rows[*].id')",
        (TODAY,),
    )
    return cur.fetchone()[0]


def inbox_total(cur, user: str) -> int:
    as_user(cur, user)
    cur.execute("select public.inbox_counts(now()) -> 'internship'")
    counts = cur.fetchone()[0] or {}
    return sum(int(v) for k, v in counts.items() if k != "fresh")


def test_une_offre_expiree_sort_de_l_inbox_de_tous_les_comptes(db, world):
    cur = db.cursor()
    assert inbox_ids(cur, world["alice"])[0] == world["pinely"]
    assert inbox_total(cur, world["bob"]) == 3
    expire(cur, world["pinely"])
    for user in (world["alice"], world["bob"]):
        assert inbox_ids(cur, user) == [world["flow"], world["jane"]]
        assert inbox_total(cur, user) == 2


def test_elle_reste_lisible_dans_la_fiche_avec_sa_raison(db, world):
    cur = db.cursor()
    expire(cur, world["pinely"], "not_found_page", "page Ashby vide (« Page not found » à l'écran)")
    as_user(cur, world["alice"])
    cur.execute(
        "select expired_at is not null, expired_reason, expired_evidence "
        "from public.my_opportunity where id = %s",
        (world["pinely"],),
    )
    assert cur.fetchone() == (
        True, "not_found_page", "page Ashby vide (« Page not found » à l'écran)"
    )
    # Lue aussi sur le catalogue lui-même (colonnes accordées une à une).
    cur.execute(
        "select expired_reason from public.opportunity where id = %s", (world["pinely"],)
    )
    assert cur.fetchone() == ("not_found_page",)


def test_rouverte_elle_revient(db, world):
    cur = db.cursor()
    expire(cur, world["flow"], "absent_from_board", "absente du board au scan du 17/10")
    as_service(cur)
    cur.execute(
        "update public.opportunity set expired_at = null, expired_reason = null, "
        "expired_evidence = null where id = %s",
        (world["flow"],),
    )
    assert world["flow"] in inbox_ids(cur, world["alice"])


def test_une_raison_connue_et_toujours_avec_sa_date(db, world):
    import psycopg

    cur = db.cursor()
    for sets in (
        "expired_at = now(), expired_reason = 'parce que'",
        "expired_at = now()",
        "expired_reason = 'http_gone'",
        "expired_at = now(), expired_reason = 'http_gone', expired_evidence = repeat('x', 301)",
    ):
        with pytest.raises(psycopg.errors.CheckViolation), db.transaction():
            as_service(cur)
            cur.execute(f"update public.opportunity set {sets} where id = %s", (world["jane"],))


def test_un_compte_n_expire_pas_une_offre_du_catalogue(db, world):
    cur = db.cursor()
    as_user(cur, world["alice"])
    cur.execute(
        "update public.opportunity set expired_at = now(), expired_reason = 'http_gone' "
        "where id = %s",
        (world["jane"],),
    )
    assert cur.rowcount == 0


def head(cur, per_account: int = 2) -> list[str]:
    as_service(cur)
    cur.execute("select id::text from public.kairo_offer_health_head(%s)", (per_account,))
    return [r[0] for r in cur.fetchall()]


def test_la_tete_de_chaque_compte_et_sa_file_a_envoyer(db, world):
    cur = db.cursor()
    as_admin(cur)
    # Bob ne note pas Jane Street haut : sa tête à 2 = Pinely, Flow ; Alice a mis Pinely en
    # candidature « saved » (file « À envoyer ») et Jane Street reste dans sa tête.
    note(cur, world["bob"], world["jane"], 10)
    cur.execute(
        "insert into public.application (user_id, opportunity_id, status) values (%s, %s, 'saved')",
        (world["alice"], world["pinely"]),
    )
    assert sorted(head(cur)) == sorted([world["pinely"], world["flow"], world["jane"]])
    # Vérifiée il y a peu : pas redemandée ; expirée : plus jamais.
    as_service(cur)
    cur.execute("select public.kairo_offer_checked(%s::uuid[])", ([world["flow"]],))
    assert cur.fetchone() == (1,)
    expire(cur, world["jane"])
    assert head(cur) == [world["pinely"]]


def test_expirer_entraine_les_reprises_d_agregateur_pas_les_annonces_directes(db, world):
    cur = db.cursor()
    as_admin(cur)
    linkedin = add_offer(cur, "Trading Intern", "Flow Traders", source="linkedin",
                         url="https://www.linkedin.com/jobs/view/1", duplicate_of=world["flow"])
    direct = add_offer(cur, "Trading Intern", "Flow Traders", source="ats:lever:flow",
                       duplicate_of=world["flow"])
    as_service(cur)
    cur.execute(
        "select public.kairo_offer_expire(%s::jsonb)",
        (json.dumps([{"id": world["flow"], "reason": "error_redirect", "evidence": "?error"}]),),
    )
    assert cur.fetchone() == (2,)
    cur.execute(
        "select id::text, expired_reason from public.opportunity where id = any(%s::uuid[]) "
        "order by expired_reason nulls last",
        ([world["flow"], linkedin, direct],),
    )
    assert cur.fetchall() == [
        (linkedin, "copy_of_expired"), (world["flow"], "error_redirect"), (direct, None),
    ]
    # Une seconde fois : rien ne change (la date d'expiration reste la première).
    cur.execute(
        "select public.kairo_offer_expire(%s::jsonb)",
        (json.dumps([{"id": world["flow"], "reason": "http_gone"}]),),
    )
    assert cur.fetchone() == (0,)
    cur.execute("select public.kairo_offer_reopen(%s::uuid[])", ([world["flow"]],))
    assert cur.fetchone() == (2,)
    cur.execute(
        "select count(*) from public.opportunity where expired_at is not null "
        "and id = any(%s::uuid[])",
        ([world["flow"], linkedin],),
    )
    assert cur.fetchone() == (0,)


def test_fonctions_du_worker_seulement(db, world):
    import psycopg

    cur = db.cursor()
    for sql, args in (
        ("select * from public.kairo_offer_health_head()", ()),
        ("select public.kairo_offer_expire('[]'::jsonb)", ()),
        ("select public.kairo_offer_reopen(%s::uuid[])", ([world["jane"]],)),
        ("select public.kairo_offer_checked(%s::uuid[])", ([world["jane"]],)),
    ):
        with pytest.raises(psycopg.errors.InsufficientPrivilege), db.transaction():
            as_user(cur, world["alice"])
            cur.execute(sql, args)
