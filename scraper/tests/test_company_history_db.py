"""Tests SQL de l'historique par entreprise (idée de Ben, 16 et 20/10/2026) — migrations 150
(délai noté par la personne, noms réunis par le Réseau), 151 (délai lu dans l'annonce) et 152
(offres ouvertes d'une liste d'entreprises, pour « Repostuler »).

Deux comptes, rôles et claims comme les pose PostgREST. Une entreprise se reconnaît par son nom
normalisé et par les alias EXPLICITES du Réseau du compte — jamais par ressemblance. Un délai
d'annonce ne s'écrit qu'avec sa phrase, présente dans la description, et par le service seul.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue dans
une transaction annulée à la fin.
"""

from __future__ import annotations

import os
import re
from datetime import date

import pytest

from tests.pgtenancy import add_offer, as_admin, as_anon, as_service, as_user, make_user, note

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

FIGMA_QUOTE = (
    "Candidates may not reapply to the same role while an application is active or within 90 "
    "days of receiving a rejection."
)
IMC_QUOTE = "You may submit one application per role each year."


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


# --------------------------------------------------------------------------------------------
# 150 — le délai noté par la personne
# --------------------------------------------------------------------------------------------


def put(cur, company: str, months: int, note_: str | None = None) -> dict:
    cur.execute(
        "select id, company, months, note from public.company_reapply_set(%s, %s, %s)",
        (company, months, note_),
    )
    row = cur.fetchone()
    return {"id": row[0], "company": row[1], "months": row[2], "note": row[3]}


def listed(cur) -> list[tuple]:
    cur.execute("select company, months, note, keys from public.company_reapply_list()")
    return cur.fetchall()


def test_chacun_ses_delais(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    put(cur, "Optiver", 8, "dit par la recruteuse au téléphone")
    as_user(cur, bob)
    put(cur, "Figma", 3)
    assert [r[0] for r in listed(cur)] == ["Figma"]
    cur.execute("delete from public.company_reapply")
    assert cur.rowcount == 1  # la sienne seulement
    as_user(cur, alice)
    assert listed(cur) == [("Optiver", 8, "dit par la recruteuse au téléphone", ["optiver"])]
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(
                "insert into public.company_reapply (user_id, company, months) values (%s, 'X', 1)",
                (alice,),
            ),
        ),
        why="row-level security",
    )


def test_la_meme_entreprise_ecrite_autrement_est_la_meme_ligne_et_zero_veut_dire_aucun_delai(
    db, people
):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    first = put(cur, "Jane Street", 6)
    again = put(cur, "  JANE   street ", 0)
    assert again["id"] == first["id"]
    assert listed(cur) == [("JANE street", 0, None, ["jane street"])]
    for months in (-1, 37):
        refused(
            db,
            lambda c, months=months: (as_user(c, alice), put(c, "Jane Street", months)),
            why="company_reapply_months_check",
        )
    refused(db, lambda c: (as_user(c, alice), put(c, "  ", 3)), why="company_reapply_company")


def test_les_alias_explicites_du_reseau_et_rien_d_autre(db, people):
    """QRT : l'organisation du Réseau « QRT » porte l'alias « Qube Research & Technologies »
    (posé par la personne). Le Réseau de Bob ne change rien pour Alice, ni l'inverse."""
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    # Les alias validés pour tous (company_alias, ex. 216 : Akuna, Amazon) sont la base commune.
    cur.execute("select keys from public.company_alias_groups()")
    shared = cur.fetchall()
    cur.execute("insert into reseau.organization (name) values ('QRT') returning id")
    qrt = cur.fetchone()[0]
    cur.execute(
        "insert into reseau.organization_alias (organization_id, alias) values (%s, %s)",
        (qrt, "Qube Research & Technologies"),
    )
    cur.execute("insert into reseau.organization (name) values ('Optiver')")  # un seul nom
    put(cur, "QRT", 6)
    assert listed(cur)[0][3] == ["qrt", "qube research technologies"]
    cur.execute("select keys from public.company_alias_groups()")
    assert sorted(cur.fetchall()) == sorted([*shared, (["qrt", "qube research technologies"],)])
    as_user(cur, bob)
    put(cur, "QRT", 6)
    assert listed(cur)[0][3] == ["qrt"]
    cur.execute("select keys from public.company_alias_groups()")
    assert sorted(cur.fetchall()) == sorted(shared)


def test_ni_visiteur_ni_worker(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    put(cur, "QRT", 6)
    for become in (as_anon, as_service):
        refused(
            db,
            lambda c, become=become: (become(c), c.execute("select 1 from public.company_reapply")),
            why="permission denied",
        )
    refused(
        db,
        lambda c: (as_anon(c), c.execute("select * from public.company_alias_groups()")),
        why="permission denied",
    )


# --------------------------------------------------------------------------------------------
# 151 — le délai lu dans l'annonce
# --------------------------------------------------------------------------------------------


def posting(cur, description: str, company: str = "Figma") -> str:
    as_admin(cur)
    return add_offer(
        cur, company=company, description=f"<p>About the role.</p><p>{description}</p>"
    )


def write(cur, offer: str, wait: str | None, quote: str | None) -> None:
    as_service(cur)
    cur.execute(
        "update public.opportunity set reapply_wait = %s, reapply_quote = %s where id = %s",
        (wait, quote, offer),
    )


def stored(cur, offer: str) -> tuple:
    as_admin(cur)
    cur.execute(
        "select reapply_wait, reapply_quote from public.opportunity where id = %s", (offer,)
    )
    return cur.fetchone()


def test_un_delai_s_ecrit_avec_sa_phrase_et_une_regle_de_saison_sans_date(db):
    cur = db.cursor()
    figma = posting(cur, FIGMA_QUOTE)
    write(cur, figma, "P90D", FIGMA_QUOTE)
    assert stored(cur, figma) == ("P90D", FIGMA_QUOTE)
    imc = posting(cur, IMC_QUOTE, company="IMC Trading")
    write(cur, imc, None, IMC_QUOTE)
    assert stored(cur, imc) == (None, IMC_QUOTE)
    # Un délai sans sa phrase n'en est pas un.
    other = posting(cur, "Nothing about reapplying.")
    write(cur, other, "P6M", None)
    assert stored(cur, other) == (None, None)


def test_une_phrase_absente_de_l_annonce_est_refusee(db):
    cur = db.cursor()
    figma = posting(cur, FIGMA_QUOTE)
    refused(
        db,
        lambda c: write(c, figma, "P6M", "You can reapply after 6 months."),
        why="citation n'est pas dans le texte",
    )


@pytest.mark.parametrize("wait", ["P0M", "P37M", "P731D", "P105W", "P4Y", "P6X", "6 months"])
def test_un_delai_hors_bornes_ou_mal_forme_est_refuse(db, wait):
    cur = db.cursor()
    figma = posting(cur, FIGMA_QUOTE)
    refused(db, lambda c: write(c, figma, wait, FIGMA_QUOTE), why="opportunity_reapply_check")


def test_un_compte_ne_pose_pas_de_delai_sur_une_annonce_mais_le_lit(db, people):
    alice, _ = people
    cur = db.cursor()
    figma = posting(cur, FIGMA_QUOTE)
    # La RLS ne lui ouvre aucune ligne du catalogue en écriture : rien n'est touché (et la garde
    # refuserait de toute façon un jeton de personne).
    as_user(cur, alice)
    cur.execute("savepoint attempt")
    try:
        cur.execute(
            "update public.opportunity set reapply_wait = 'P90D', reapply_quote = %s where id = %s",
            (FIGMA_QUOTE, figma),
        )
        touched = cur.rowcount
    except Exception:  # noqa: BLE001 — n'importe quel refus de la base
        touched = 0
    cur.execute("rollback to savepoint attempt")
    assert touched == 0
    assert stored(cur, figma) == (None, None)
    write(cur, figma, "P90D", FIGMA_QUOTE)
    as_user(cur, alice)
    # `my_opportunity` n'est pas touchée : l'app lit les deux colonnes dans la table (droit par
    # colonne), comme le plafond de candidatures.
    cur.execute(
        "select reapply_wait, reapply_quote from public.opportunity where id = %s", (figma,)
    )
    assert cur.fetchone() == ("P90D", FIGMA_QUOTE)


def test_un_texte_relu_sans_la_phrase_fait_tomber_le_delai(db):
    cur = db.cursor()
    figma = posting(cur, FIGMA_QUOTE)
    write(cur, figma, "P90D", FIGMA_QUOTE)
    as_service(cur)
    cur.execute(
        "update public.opportunity set description = 'Nouveau texte, sans délai.' where id = %s",
        (figma,),
    )
    assert stored(cur, figma) == (None, None)


# --------------------------------------------------------------------------------------------
# 152 — les offres ouvertes d'une liste d'entreprises (« Repostuler »)
# --------------------------------------------------------------------------------------------


def open_offers(cur, keys: list[str], space: str = "internship", min_score: int = 70) -> list:
    cur.execute(
        "select company, title, score from public.company_open_offers(%s, %s, %s, %s)",
        (keys, space, date(2026, 10, 20), min_score),
    )
    return cur.fetchall()


def test_la_cle_indexee_est_celle_du_reseau(db):
    cur = db.cursor()
    as_admin(cur)
    for name in ("Société Générale", "Qube Research & Technologies", "  D. E. Shaw ", "", None):
        cur.execute(
            "select public.company_key(%s) = reseau.organization_match_key(%s)", (name, name)
        )
        assert cur.fetchone() == (True,), name


def test_repostuler_rend_les_offres_ouvertes_bien_notees_du_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    as_admin(cur)
    good = add_offer(cur, "Quant Trader Intern", "Optiver", deadline=date(2026, 11, 30))
    weak = add_offer(cur, "Ops Intern", "Optiver")
    tracked = add_offer(cur, "Quant Researcher Intern", "OPTIVER")
    expired = add_offer(cur, "Old posting", "Optiver")
    passed = add_offer(cur, "Closed", "Optiver", deadline=date(2026, 10, 1))
    job = add_offer(cur, "Graduate Trader", "Optiver", space="job", kind="job")
    other = add_offer(cur, "Quant Intern", "Optiver Asia")  # autre clé : jamais rapprochée
    for offer, score in ((good, 88), (weak, 40), (tracked, 90), (expired, 92), (passed, 85),
                         (job, 80), (other, 95)):  # fmt: skip
        note(cur, alice, offer, score)
    note(cur, bob, good, 50)
    cur.execute(
        "update public.opportunity set expired_at = now(), expired_reason = 'absent_from_board' "
        "where id = %s",
        (expired,),
    )
    cur.execute(
        "insert into public.application (user_id, opportunity_id, status) values (%s, %s, 'saved')",
        (alice, tracked),
    )
    as_user(cur, alice)
    assert open_offers(cur, ["optiver"]) == [("Optiver", "Quant Trader Intern", 88)]
    assert open_offers(cur, ["optiver"], space="job") == [("Optiver", "Graduate Trader", 80)]
    # Sa note à elle, pas celle d'un autre compte.
    as_user(cur, bob)
    assert open_offers(cur, ["optiver"]) == []
    assert open_offers(cur, ["optiver"], min_score=50) == [("Optiver", "Quant Trader Intern", 50)]
    refused(db, lambda c: (as_anon(c), open_offers(c, ["optiver"])), why="permission denied")


def test_repostuler_passe_par_l_index(db, people):
    """Sans l'index, 2,3 s de parcours du catalogue (mesuré en prod le 20/10)."""
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    cur.execute("set local enable_seqscan = off")
    cur.execute(
        "explain select id from public.opportunity "
        "where public.company_key(company) = any(array['optiver']) and expired_at is null"
    )
    plan = "\n".join(r[0] for r in cur.fetchall())
    # 152 : index partiel ; depuis la 190, l'index complet de la même clé (retirées comprises).
    assert re.search(r"opportunity_company_key(_all)?_idx", plan), plan
