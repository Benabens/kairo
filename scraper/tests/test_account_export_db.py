"""Tests SQL de l'export du compte (141, refait par la 223) : un compte récupère TOUTES ses
données, abonné ou non — c'est ce qui reste ouvert quand le paywall ferme tout le reste.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_account_export_db.py -q

Le garde-fou : toute table qui porte une colonne de compte est soit exportée, soit écartée au
catalogue avec sa raison (`kairo_account_export_catalog()`) ; une table ajoutée sans décision
fait échouer `test_toute_table_a_compte_est_exportee_ou_ecartee_avec_raison`. Idem pour un
bucket de fichiers. Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans
KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os
import re

import pytest

from tests.pgtenancy import add_offer, as_admin, as_anon, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

EXPORT = "select public.kairo_account_export()"
PAGE = "select public.kairo_account_export_page(%s, %s, %s)"
PAGE_MAX = 1000

# Toute table, hors schémas système, qui désigne un compte : une clé étrangère vers auth.users,
# ou une colonne de compte même sans clé (mail_gmail_revoke garde son user_id après la suppression).
ACCOUNT_TABLES = """
select n.nspname, c.relname
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p')
  and n.nspname not in ('auth', 'storage', 'extensions', 'information_schema', 'kairo_test')
  and n.nspname !~ '^pg_'
  and (
    exists (select 1 from pg_constraint k
            where k.conrelid = c.oid and k.contype = 'f' and k.confrelid = 'auth.users'::regclass)
    or exists (select 1 from pg_attribute a
               where a.attrelid = c.oid and not a.attisdropped
                 and a.attname in ('user_id', 'owner_id', 'added_by'))
  )
"""
CATALOG = (
    "select schema_name, table_name, section, account_column, exported, keep_columns, "
    "drop_columns, reason from public.kairo_account_export_catalog()"
)
# Un nom de colonne qui dit « secret » ne sort jamais, quelle que soit la table. Mot entier entre
# « _ » : un compteur `input_tokens` n'est pas un jeton.
SECRET_COLUMN = re.compile(r"(^|_)(token|secret|sealed|verifier|password|confirm_code)($|_)|stripe")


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
    cur.execute("select to_regprocedure('public.kairo_account_export_catalog()') is not null")
    if not cur.fetchone()[0]:
        pytest.fail("migration 223 non appliquée : kairo_account_export_catalog() absente")
    return cur


def catalog(cur) -> list[dict]:
    as_admin(cur)
    cur.execute(CATALOG)
    cols = [d.name for d in cur.description]
    return [dict(zip(cols, row, strict=True)) for row in cur.fetchall()]


@pytest.fixture
def people(cur) -> tuple[str, str]:
    """Alice et Bob, chacun avec ses lignes dans des tables de chaque époque (141 et après) et un
    fichier ; chaque texte porte le nom de son compte, pour voir une fuite d'un coup d'œil."""
    alice, bob = make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")
    as_admin(cur)
    for user, who in ((alice, "Alice"), (bob, "Bob")):
        cur.execute(
            "insert into public.todo (user_id, text) values (%s, %s)", (user, f"Tâche de {who}")
        )
        cur.execute(
            "insert into reseau.person (owner_id, slug, first_name) values (%s, %s, %s)",
            (user, who.lower(), who),
        )
        cur.execute(
            "insert into public.interview (user_id, company, notes) values (%s, %s, %s)",
            (user, f"Firme de {who}", f"Entretien de {who}"),
        )
        cur.execute(
            "insert into public.skill_post (user_id, summary) values (%s, %s)",
            (user, f"Veille de {who}"),
        )
        cur.execute(
            "insert into public.cv_answer (user_id, question_key, answer) values (%s, 'pitch', %s)",
            (user, f"Pitch de {who}"),
        )
        cur.execute(
            "insert into public.mail_gmail (user_id, address, token_sealed) values (%s, %s, %s)",
            (user, f"{who.lower()}@gmail.com", f"v1.AAAAAAAAAAAAAAAA.jetonscelle{who}" + "x" * 40),
        )
        cur.execute(
            "insert into storage.objects (bucket_id, name) values ('interview-files', %s)",
            (f"{user}/capture-de-{who}.png",),
        )
    return alice, bob


def begin(cur, user: str, email: str) -> dict:
    as_user(cur, user, email)
    cur.execute(EXPORT)
    return cur.fetchone()[0]


def page(cur, section: str, after: list | None = None, limit: int = PAGE_MAX) -> dict:
    """Une page : `rows`, et `next` (le curseur de la suivante, ou None à la dernière)."""
    cur.execute(PAGE, (section, after, limit))
    return cur.fetchone()[0]


def full_export(cur, user: str, email: str) -> dict:
    """Ce que fait le bouton de l'app : le manifeste, puis chaque section page par page."""
    manifest = begin(cur, user, email)
    data = {}
    for s in manifest["sections"]:
        rows: list = []
        after = None
        while True:
            got = page(cur, s["section"], after)
            rows += got["rows"]
            after = got["next"]
            if after is None:
                break
        assert len(rows) == s["rows"], (
            f"section {s['section']} : {len(rows)} lignes sur {s['rows']}"
        )
        data[s["section"]] = rows
    return {**manifest, "data": data}


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def test_toute_table_a_compte_est_exportee_ou_ecartee_avec_raison(cur):
    cur.execute(ACCOUNT_TABLES)
    tables = {f"{s}.{t}" for s, t in cur.fetchall()}
    entries = catalog(cur)
    decided = {f"{e['schema_name']}.{e['table_name']}" for e in entries}
    assert sorted(tables - decided) == [], "tables par compte sans décision d'export"
    assert sorted(decided - tables) == [], "le catalogue nomme des tables qui n'existent plus"
    assert len(decided) == len(entries), "une table décidée deux fois"
    for e in entries:
        assert e["reason"] and len(e["reason"].strip()) >= 10, f"{e['table_name']} : raison absente"


# Une table sans colonne de compte, mais rattachée par clé étrangère à une table de compte, porte
# elle aussi des données d'un compte : elle doit en recevoir une (et passer au catalogue). Seule
# exception : le catalogue partagé des offres (`opportunity`, dont seules les lignes `added_by`
# sont à un compte) — les tables qui le prolongent décrivent des annonces, pas un compte.
CHILD_TABLES = """
with acct as (
  select c.oid from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and n.nspname in ('public', 'reseau')
    and exists (select 1 from pg_attribute a where a.attrelid = c.oid and not a.attisdropped
                and a.attname in ('user_id', 'owner_id', 'added_by'))
)
select distinct n.nspname || '.' || c.relname || ' -> ' || f.relname
from pg_constraint k
join pg_class c on c.oid = k.conrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_class f on f.oid = k.confrelid
where k.contype = 'f' and k.confrelid in (select oid from acct)
  and k.conrelid not in (select oid from acct)
  and k.confrelid <> 'public.opportunity'::regclass
"""


def test_aucune_table_fille_d_un_compte_sans_colonne_de_compte(cur):
    cur.execute(CHILD_TABLES)
    assert cur.fetchall() == [], "table rattachée à un compte sans colonne de compte : hors export"


def test_aucune_colonne_secrete_ne_sort_et_la_colonne_de_compte_non_plus(cur):
    for e in catalog(cur):
        if not e["exported"]:
            continue
        cur.execute(
            "select a.attname from pg_attribute a where a.attrelid = %s::regclass "
            "and a.attnum > 0 and not a.attisdropped",
            (f"{e['schema_name']}.{e['table_name']}",),
        )
        columns = {r[0] for r in cur.fetchall()}
        assert e["account_column"] in columns, e["table_name"]
        if e["keep_columns"]:
            assert set(e["keep_columns"]) <= columns, f"{e['table_name']} : colonne gardée inconnue"
            out = set(e["keep_columns"])
        else:
            assert set(e["drop_columns"] or []) <= columns, (
                f"{e['table_name']} : colonne retirée inconnue"
            )
            out = columns - set(e["drop_columns"] or [])
        assert e["account_column"] not in out, e["table_name"]
        leaking = sorted(c for c in out if SECRET_COLUMN.search(c))
        assert leaking == [], f"{e['table_name']} exporterait {leaking}"


def test_le_manifeste_annonce_chaque_section_exportee_et_dit_ce_qui_ne_sort_pas(cur, people):
    alice, _bob = people
    entries = catalog(cur)
    manifest = begin(cur, alice, "alice@example.org")
    assert manifest["format"] == "kairo-export-2"
    assert manifest["account"]["email"] == "alice@example.org"
    assert {s["section"] for s in manifest["sections"]} == {
        e["section"] for e in entries if e["exported"]
    }
    assert {n["table"] for n in manifest["not_exported"]} == {
        f"{e['schema_name']}.{e['table_name']}" for e in entries if not e["exported"]
    }
    assert all(n["reason"] for n in manifest["not_exported"])


def test_chacun_exporte_toutes_ses_donnees_et_seulement_les_siennes(cur, people):
    alice, bob = people
    data = full_export(cur, alice, "alice@example.org")["data"]
    assert [t["text"] for t in data["todo"]] == ["Tâche de Alice"]
    assert [p["first_name"] for p in data["reseau.person"]] == ["Alice"]
    assert [i["notes"] for i in data["interview"]] == ["Entretien de Alice"]
    assert [p["summary"] for p in data["skill_post"]] == ["Veille de Alice"]
    assert [a["answer"] for a in data["cv_answer"]] == ["Pitch de Alice"]
    assert [m["address"] for m in data["mail_gmail"]] == ["alice@gmail.com"]
    # Liste blanche : ni le jeton scellé, ni les colonnes que l'API cache au compte (177).
    assert not {"token_sealed", "backfill_seen"} & set(data["mail_gmail"][0])
    text = json.dumps(data)
    assert "Bob" not in text and "bob@" not in text and bob not in text
    assert alice not in text  # la colonne de compte ne sort pas


def test_les_fichiers_du_compte_sont_listes_dans_chaque_bucket(cur, people):
    alice, bob = people
    as_admin(cur)
    cur.execute("select id from storage.buckets")
    buckets = [r[0] for r in cur.fetchall()]
    for bucket in buckets:
        cur.execute(
            "insert into storage.objects (bucket_id, name) values (%s, %s)",
            (bucket, f"{alice}/f-{bucket}"),
        )
    files = begin(cur, alice, "alice@example.org")["files"]
    assert {f["bucket"] for f in files} == set(buckets), "un bucket de fichiers n'est pas exporté"
    assert all(f["name"].startswith(f"{alice}/") for f in files)
    assert bob not in json.dumps(files)


def test_ni_secret_ni_journal_technique_dans_l_export(cur, people):
    alice, _bob = people
    as_admin(cur)
    cur.execute(
        "insert into public.subscription (user_id, plan, status, stripe_customer_id) "
        "values (%s, 'pro', 'active', 'cus_secret')",
        (alice,),
    )
    add_offer(cur, "Stage privé", "Acme", added_by=alice, owner_only=True)
    export = full_export(cur, alice, "alice@example.org")
    [offer] = export["data"]["offers_added"]
    assert offer["title"] == "Stage privé"
    assert not {"dedupe_hash", "alive_checked_at", "cluster_key", "added_by"} & set(offer)
    for internal in (
        "apply_profile_secret",
        "copilot_pairing",
        "mail_gmail_revoke",
        "billing_event",
    ):
        assert internal not in export["data"]
    text = json.dumps(export)
    assert "cus_secret" not in text and "jetonscelle" not in text
    [subscription] = export["data"]["subscription"]
    assert set(subscription) == {
        "plan",
        "status",
        "current_period_end",
        "trial_end",
        "cancel_at_period_end",
        "cancel_at",
    }


def test_une_page_ne_s_ouvre_qu_apres_un_export_et_pour_une_section_exportee(db, cur, people):
    alice, _bob = people
    as_user(cur, alice, "alice@example.org")
    refused(
        db,
        lambda c: (as_user(c, alice, "alice@example.org"), c.execute(PAGE, ("todo", None, 10))),
        why="lance l'export",
    )
    begin(cur, alice, "alice@example.org")
    assert len(page(cur, "todo", None, 10)["rows"]) == 1
    for section in ("apply_profile_secret", "public.todo", "auth.users", "inconnue"):
        refused(
            db,
            lambda c, s=section: (
                as_user(c, alice, "alice@example.org"),
                c.execute(PAGE, (s, None, 10)),
            ),
            why="section inconnue",
        )


def test_une_page_rend_au_plus_mille_lignes_dans_un_ordre_stable(cur, people):
    """Le cas du propriétaire : des dizaines de milliers de notes d'offres, lues page par page."""
    alice, _bob = people
    as_admin(cur)
    cur.execute(
        "with o as (insert into public.opportunity "
        "  (dedupe_hash, space, kind, title, company, source) "
        "  select 'p-' || g, 'internship', 'internship', 'Stage ' || g, 'Acme', 'custom:test' "
        "  from generate_series(1, 1500) g returning id) "
        "insert into public.opportunity_user (user_id, opportunity_id, score) "
        "select %s, o.id, 50 from o",
        (alice,),
    )
    manifest = begin(cur, alice, "alice@example.org")
    assert next(s["rows"] for s in manifest["sections"] if s["section"] == "offer_notes") == 1500
    first = page(cur, "offer_notes", None, 5000)
    assert len(first["rows"]) == PAGE_MAX and first["next"] is not None
    second = page(cur, "offer_notes", first["next"], 5000)
    assert len(second["rows"]) == 500 and second["next"] is None
    ids = [n["opportunity_id"] for n in first["rows"] + second["rows"]]
    assert len(set(ids)) == 1500 and ids == sorted(ids)
    head = page(cur, "offer_notes", None, 3)
    assert head["rows"] == first["rows"][:3]
    assert page(cur, "offer_notes", head["next"], 3)["rows"] == first["rows"][3:6]


def test_un_curseur_mal_forme_est_refuse(db, cur, people):
    alice, _bob = people
    begin(cur, alice, "alice@example.org")
    for after, why in ((["a", "b"], "curseur invalide"), (["pas-un-uuid"], "invalid input syntax")):
        refused(
            db,
            lambda c, a=after: (
                as_user(c, alice, "alice@example.org"),
                c.execute(PAGE, ("todo", a, 10)),
            ),
            why=why,
        )


def test_l_export_reste_ouvert_sans_abonnement_quand_le_paywall_ferme_tout(cur, people):
    _alice, bob = people
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    as_user(cur, bob, "bob@example.org")
    cur.execute("select count(*) from public.todo")
    assert cur.fetchone()[0] == 0  # l'app lui est fermée…
    data = full_export(cur, bob, "bob@example.org")["data"]
    assert [t["text"] for t in data["todo"]] == ["Tâche de Bob"]  # …ses données, non


def test_un_visiteur_n_exporte_rien(db, cur):
    refused(db, lambda c: (as_anon(c), c.execute(EXPORT)), why="permission denied")
    refused(
        db, lambda c: (as_anon(c), c.execute(PAGE, ("todo", None, 10))), why="permission denied"
    )
    refused(db, lambda c: (as_anon(c), c.execute(CATALOG)), why="permission denied")


def test_le_catalogue_reste_prive_aux_comptes(db, cur, people):
    alice, _bob = people
    refused(
        db,
        lambda c: (as_user(c, alice, "alice@example.org"), c.execute(CATALOG)),
        why="permission denied",
    )


def test_trois_exports_par_jour_pas_plus(db, cur, people):
    alice, _bob = people
    for _ in range(3):
        begin(cur, alice, "alice@example.org")
    refused(
        db,
        lambda c: (as_user(c, alice, "alice@example.org"), c.execute(EXPORT)),
        why="réessaie demain",
    )
