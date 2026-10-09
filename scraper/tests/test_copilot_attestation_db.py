"""Tests SQL des cases de consentement (migration 083) : le choix de la personne par TYPE de
case, et les formulations qu'elle a rangées elle-même.

La règle de Ben (07/10) : une case n'est jamais cochée d'office — seulement selon un choix
enregistré, par type, sous le jeton de la personne. Sur SON compte, les dix types sont sur
« cocher pour moi », écrits une fois à la première ouverture du copilote ; pour tout autre
compte, rien n'est écrit : pas de ligne = lui demander.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os

import pytest

from tests.pgtenancy import (
    OWNER_ID,
    as_admin,
    as_anon,
    as_owner,
    as_service,
    as_user,
    make_user,
)

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

TYPES = [
    "truthfulness",
    "privacy_notice",
    "data_processing",
    "data_retention",
    "talent_pool",
    "marketing",
    "background_check",
    "criminal_record",
    "sanctions",
    "non_compete",
    "acknowledgment",  # onzième type, migration 088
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
def alice(db) -> str:
    cur = db.cursor()
    as_admin(cur)
    return make_user(cur, "alice@example.org")


def refused(db, sql: str, params: tuple = (), *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        db.cursor().execute(sql, params)


def choices(cur, user_id: str) -> dict[str, str]:
    as_admin(cur)
    cur.execute("select type, choice from public.attestation_choice where user_id = %s", (user_id,))
    return dict(cur.fetchall())


# --------------------------------------------------------------------------- #
# Les règles de Ben : écrites une fois, sous son jeton, et montrées
# --------------------------------------------------------------------------- #
def test_premiere_ouverture_du_proprietaire_ses_onze_types_sur_cocher(db):
    cur = db.cursor()
    as_owner(cur)
    cur.execute("select public.attestation_owner_defaults()")
    assert cur.fetchone() == (True,)
    assert choices(cur, OWNER_ID) == dict.fromkeys(TYPES, "check")


def test_les_regles_ne_sont_posees_qu_une_fois_ce_qu_il_change_reste(db):
    cur = db.cursor()
    as_owner(cur)
    cur.execute("select public.attestation_owner_defaults()")
    # Il repasse deux types sur « me demander », un sur « laisser décochée ».
    cur.execute(
        "update public.attestation_choice set choice = 'ask' "
        "where type in ('criminal_record', 'non_compete')"
    )
    cur.execute("update public.attestation_choice set choice = 'leave' where type = 'marketing'")
    cur.execute("select public.attestation_owner_defaults()")
    assert cur.fetchone() == (False,)
    mine = choices(cur, OWNER_ID)
    assert (mine["criminal_record"], mine["non_compete"], mine["marketing"]) == (
        "ask",
        "ask",
        "leave",
    )
    # Même tout repassé sur « me demander » : rien n'est remis sur « cocher » derrière son dos.
    as_owner(cur)
    cur.execute("update public.attestation_choice set choice = 'ask'")
    cur.execute("select public.attestation_owner_defaults()")
    assert cur.fetchone() == (False,)
    assert set(choices(cur, OWNER_ID).values()) == {"ask"}


def test_le_onzieme_type_est_pose_une_fois_a_qui_avait_deja_ses_dix_regles(db):
    """088 : un propriétaire d'avant (dix lignes, dont certaines changées) reçoit la ligne des
    accusés de lecture UNE fois, annoncée ; rien d'autre ne bouge, et ce qu'il en fait reste."""
    cur = db.cursor()
    as_owner(cur)
    cur.execute("select public.attestation_owner_defaults()")
    cur.execute("update public.attestation_choice set choice = 'ask' where type = 'marketing'")
    cur.execute(
        "delete from public.attestation_choice where type = 'acknowledgment'"
    )  # l'état d'avant la 088
    cur.execute("select public.attestation_owner_defaults()")
    assert cur.fetchone() == (True,)
    mine = choices(cur, OWNER_ID)
    assert (mine["acknowledgment"], mine["marketing"], len(mine)) == ("check", "ask", len(TYPES))
    # Il la repasse sur « me demander » : elle n'est jamais remise sur « cocher ».
    as_owner(cur)
    cur.execute("update public.attestation_choice set choice = 'ask' where type = 'acknowledgment'")
    cur.execute("select public.attestation_owner_defaults()")
    assert cur.fetchone() == (False,)
    assert choices(cur, OWNER_ID)["acknowledgment"] == "ask"


def test_le_onzieme_type_se_regle_et_se_range_comme_les_autres(db, alice):
    cur = db.cursor()
    as_user(cur, alice)
    cur.execute("select public.attestation_owner_defaults()")
    assert cur.fetchone() == (False,)  # pas propriétaire : aucune ligne
    cur.execute(
        "insert into public.attestation_choice (type, choice) values ('acknowledgment', 'check')"
    )
    cur.execute(
        "insert into public.attestation_wording (fingerprint, label, type) "
        "values (%s, %s, 'acknowledgment')",
        ("a" * 24, "I am aware that I can only apply to one role"),
    )
    assert choices(cur, alice) == {"acknowledgment": "check"}


def test_un_autre_compte_n_a_aucune_regle_pas_de_ligne_vaut_demander(db, alice):
    cur = db.cursor()
    as_user(cur, alice, "alice@example.org")
    cur.execute("select public.attestation_owner_defaults()")
    assert cur.fetchone() == (False,)
    assert choices(cur, alice) == {}
    as_anon(cur)
    refused(db, "select public.attestation_owner_defaults()", why="permission denied")


# --------------------------------------------------------------------------- #
# Le choix par type
# --------------------------------------------------------------------------- #
def test_chacun_regle_ses_types_et_ne_voit_que_les_siens(db, alice):
    cur = db.cursor()
    as_user(cur, alice, "alice@example.org")
    cur.execute(
        "insert into public.attestation_choice (type, choice) values ('truthfulness', 'check')"
    )
    as_owner(cur)
    cur.execute("select public.attestation_owner_defaults()")
    cur.execute("select count(*) from public.attestation_choice")
    assert cur.fetchone() == (len(TYPES),)
    cur.execute("update public.attestation_choice set choice = 'leave' where type = 'truthfulness'")
    assert choices(cur, alice) == {"truthfulness": "check"}
    # Écrire pour un autre compte : refusé.
    as_user(cur, alice, "alice@example.org")
    refused(
        db,
        "insert into public.attestation_choice (user_id, type, choice) "
        "values (%s, 'marketing', 'check')",
        (OWNER_ID,),
        why="row-level security",
    )
    as_anon(cur)
    refused(db, "select count(*) from public.attestation_choice", why="permission denied")


def test_pas_de_regle_pour_une_case_inclassable_ni_de_choix_hors_liste(db):
    cur = db.cursor()
    as_owner(cur)
    refused(
        db,
        "insert into public.attestation_choice (type, choice) values ('other', 'check')",
        why="attestation_choice_type_check",
    )
    refused(
        db,
        "insert into public.attestation_choice (type, choice) values ('marketing', 'toujours')",
        why="attestation_choice_choice_check",
    )


def test_un_worker_lit_les_regles_et_n_en_ecrit_aucune(db):
    cur = db.cursor()
    as_owner(cur)
    cur.execute("select public.attestation_owner_defaults()")
    as_service(cur)
    cur.execute("select count(*) from public.attestation_choice where user_id = %s", (OWNER_ID,))
    assert cur.fetchone() == (len(TYPES),)
    refused(
        db,
        "insert into public.attestation_choice (user_id, type, choice) "
        "values (%s, 'truthfulness', 'check')",
        (OWNER_ID,),
        why="permission denied",
    )
    refused(db, "update public.attestation_choice set choice = 'check'", why="permission denied")
    refused(db, "select public.attestation_owner_defaults()", why="permission denied")


# --------------------------------------------------------------------------- #
# Les formulations rangées par la personne
# --------------------------------------------------------------------------- #
def test_une_formulation_rangee_vaut_accord_sauf_mention_contraire(db, alice):
    cur = db.cursor()
    as_owner(cur)
    cur.execute(
        "insert into public.attestation_wording (fingerprint, label, type) "
        "values (repeat('d', 24), 'I have read the privacy policy', 'privacy_notice')"
    )
    cur.execute(
        "insert into public.attestation_wording (fingerprint, label, type, checked_means) "
        "values (repeat('e', 24), 'Tick if you do NOT want our news', 'marketing', 'refuse')"
    )
    cur.execute("select checked_means from public.attestation_wording order by fingerprint")
    assert cur.fetchall() == [("accept",), ("refuse",)]
    # Une case peut être rangée « inconnue » (elle restera posée) ; un sens hors liste, non.
    cur.execute(
        "insert into public.attestation_wording (fingerprint, label, type) "
        "values (repeat('f', 24), 'I agree to binding arbitration', 'other')"
    )
    refused(
        db,
        "insert into public.attestation_wording (fingerprint, label, type, checked_means) "
        "values (repeat('a', 24), 'x', 'marketing', 'peut-être')",
        why="attestation_wording_checked_means_check",
    )
    refused(
        db,
        "insert into public.attestation_wording (fingerprint, label, type) "
        "values ('pas-une-empreinte', 'x', 'marketing')",
        why="attestation_wording_fingerprint_check",
    )
    as_user(cur, alice, "alice@example.org")
    cur.execute("select count(*) from public.attestation_wording")
    assert cur.fetchone() == (0,)
    as_service(cur)
    cur.execute("select count(*) from public.attestation_wording")
    assert cur.fetchone() == (3,)
    refused(db, "delete from public.attestation_wording", why="permission denied")
