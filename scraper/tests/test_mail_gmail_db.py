"""Tests SQL de « Connecter Gmail » (migration 177) : chaque compte abonné connecte SA boîte en
lecture seule ; la base ne garde que le jeton SCELLÉ (clé hors base), qu'aucun compte ne relit ;
plafond de boîtes (100 tant que Google n'a pas vérifié l'application) ; déconnexion toujours
permise ; le worker lit les boîtes des comptes qui ont accès, une lecture en file à la fois.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

SEALED = "v1.AAAAAAAAAAAAAAAA." + "B" * 60
SEALED_2 = "v1.CCCCCCCCCCCCCCCC." + "D" * 60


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
    cur.execute("update public.kairo_config set paywall = false, mail_gmail_cap = 100")
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def save(cur, user: str, sealed: str = SEALED, address: str = "alice@gmail.com") -> None:
    as_user(cur, user)
    cur.execute("select public.mail_gmail_save(%s, %s)", (address, sealed))


def jobs(cur, user: str) -> list[tuple]:
    as_admin(cur)
    cur.execute(
        "select backend, status from public.llm_job where user_id = %s and kind = 'mail_gmail'",
        (user,),
    )
    return cur.fetchall()


def subscribe(cur, user: str) -> None:
    as_admin(cur)
    cur.execute(
        "insert into public.subscription (user_id, plan, status, current_period_end) "
        "values (%s, 'pro', 'active', now() + interval '20 days')",
        (user,),
    )


def test_connecter_garde_le_jeton_scelle_et_lance_la_premiere_lecture(db, people):
    alice, _ = people
    cur = db.cursor()
    save(cur, alice)
    as_admin(cur)
    cur.execute(
        "select address, token_sealed, backfill_since = public.mail_gmail_season_start(), "
        "extract(month from backfill_since), extract(day from backfill_since) "
        "from public.mail_gmail where user_id = %s",
        (alice,),
    )
    assert cur.fetchone() == ("alice@gmail.com", SEALED, True, 7, 1)
    assert jobs(cur, alice) == [("sdk", "queued")]
    # Se reconnecter remplace le jeton, garde le rattrapage, n'enfile pas une seconde lecture.
    as_admin(cur)
    cur.execute(
        "update public.mail_gmail set backfill_until = now(), error = 'retirée' where user_id = %s",
        (alice,),
    )
    save(cur, alice, SEALED_2)
    as_admin(cur)
    cur.execute(
        "select token_sealed, backfill_until is not null, error from public.mail_gmail "
        "where user_id = %s",
        (alice,),
    )
    assert cur.fetchone() == (SEALED_2, True, None)
    assert len(jobs(cur, alice)) == 1


def test_le_proprietaire_est_lu_par_son_abonnement_claude(db, people):
    cur = db.cursor()
    as_admin(cur)
    cur.execute("delete from public.mail_gmail where user_id = %s", (OWNER_ID,))
    cur.execute(
        "delete from public.llm_job where user_id = %s and kind = 'mail_gmail'", (OWNER_ID,)
    )
    save(cur, OWNER_ID, address="ben@gmail.com")
    assert jobs(cur, OWNER_ID) == [("claude-cli", "queued")]


def test_personne_ne_relit_le_jeton_pas_meme_le_sien(db, people):
    alice, bob = people
    cur = db.cursor()
    save(cur, alice)
    as_user(cur, alice)
    cur.execute("select address, backfill_since is not null, error from public.mail_gmail")
    assert cur.fetchall() == [("alice@gmail.com", True, None)]
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute("select token_sealed from public.mail_gmail")),
        why="permission denied",
    )
    as_user(cur, bob)
    cur.execute("select count(*) from public.mail_gmail")
    assert cur.fetchone() == (0,)
    # Personne n'écrit la table à la main, ni ne lit un jeton par une fonction du worker.
    refused(
        db,
        lambda c: (
            as_user(c, bob),
            c.execute(
                "insert into public.mail_gmail (user_id, token_sealed) values (%s, %s)",
                (bob, SEALED),
            ),
        ),
        why="permission denied",
    )
    for call in (
        "select * from public.mail_gmail_accounts()",
        "select public.mail_gmail_enqueue()",
        f"select public.mail_gmail_progress('{alice}')",
        "select * from public.mail_gmail_revoke",
    ):
        refused(db, lambda c, q=call: (as_user(c, bob), c.execute(q)), why="permission denied")
    refused(
        db,
        lambda c: (as_anon(c), c.execute("select * from public.mail_gmail_slots()")),
        why="permission denied",
    )


def test_un_jeton_qui_n_est_pas_scelle_est_refuse(db, people):
    alice, _ = people
    refused(
        db, lambda c: save(c, alice, "1//0refresh-token-en-clair"), why="mail_gmail_token_check"
    )


def test_le_plafond_compte_pour_toujours_et_un_compte_compte_se_reconnecte(db, people):
    alice, bob = people
    cur = db.cursor()
    as_admin(cur)
    cur.execute("select mail_gmail_granted from public.kairo_config")
    used = cur.fetchone()[0]
    cur.execute("update public.kairo_config set mail_gmail_cap = %s", (used + 1,))
    save(cur, alice)
    as_user(cur, bob)
    cur.execute("select cap, used, mine, connected from public.mail_gmail_slots()")
    assert cur.fetchone() == (used + 1, used + 1, False, False)
    import psycopg

    with pytest.raises(psycopg.Error) as full, db.transaction():
        save(db.cursor(), bob, address="bob@gmail.com")
    assert full.value.sqlstate == "KG001"  # un code à lui : l'app le reconnaît sans lire le texte
    # Alice se déconnecte : sa place reste prise (Google la compte pour toujours) ; elle, elle se
    # reconnecte ; Bob, non.
    as_user(cur, alice)
    cur.execute("select public.mail_gmail_forget()")
    refused(db, lambda c: save(c, bob, address="bob@gmail.com"), why="complète")
    save(cur, alice, SEALED_2)
    as_admin(cur)
    cur.execute("select mail_gmail_granted from public.kairo_config")
    assert cur.fetchone() == (used + 1,)
    # La table des comptes comptés ne se lit pas par un compte.
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute("select * from public.mail_gmail_ever")),
        why="permission denied",
    )


def test_sans_abonnement_on_ne_connecte_pas_mais_on_deconnecte_toujours(db, people):
    alice, bob = people
    cur = db.cursor()
    save(cur, bob, address="bob@gmail.com")
    subscribe(cur, alice)
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true")
    refused(db, lambda c: save(c, bob, SEALED_2, "bob@gmail.com"), why="Abonnement")
    save(cur, alice)
    # Le worker ne lit plus la boîte de Bob ; celle d'Alice, oui.
    as_service(cur)
    cur.execute("select user_id::text from public.mail_gmail_accounts()")
    readable = {r[0] for r in cur.fetchall()}
    assert alice in readable and bob not in readable
    as_user(cur, bob)
    cur.execute("select connected from public.mail_gmail_slots()")
    assert cur.fetchone() == (True,)  # sans abonnement, il voit qu'elle est connectée
    cur.execute("select public.mail_gmail_forget()")
    assert cur.fetchone() == (True,)
    as_admin(cur)
    cur.execute("select count(*) from public.mail_gmail where user_id = %s", (bob,))
    assert cur.fetchone() == (0,)
    assert jobs(cur, bob) == []


def test_deconnecter_ne_rend_jamais_le_jeton_et_le_met_en_file_de_revocation(db, people):
    alice, _ = people
    cur = db.cursor()
    save(cur, alice)
    as_user(cur, alice)
    cur.execute("select public.mail_gmail_forget()")
    assert cur.fetchone() == (True,)
    cur.execute("select public.mail_gmail_forget()")
    assert cur.fetchone() == (False,)
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute("select * from public.mail_gmail_revoke")),
        why="permission denied",
    )
    as_service(cur)
    cur.execute("select token_sealed from public.mail_gmail_revoke where user_id = %s", (alice,))
    assert cur.fetchall() == [(SEALED,)]


def test_le_worker_enfile_une_lecture_par_boite_et_suit_le_rattrapage(db, people):
    alice, bob = people
    cur = db.cursor()
    save(cur, alice)
    save(cur, bob, address="bob@gmail.com")
    as_service(cur)
    cur.execute("select public.mail_gmail_enqueue()")
    assert cur.fetchone() == (0,)  # une lecture attend déjà pour chacune
    as_admin(cur)
    cur.execute("update public.llm_job set status = 'done' where kind = 'mail_gmail'")
    as_service(cur)
    cur.execute("select public.mail_gmail_enqueue()")
    assert cur.fetchone()[0] >= 2
    cur.execute(
        "select public.mail_gmail_progress(%s, '2026-08-01T00:00:00Z', false, 12, 3, 'x')", (alice,)
    )
    cur.execute(
        "select public.mail_gmail_progress(%s, '2026-07-15T00:00:00Z', true, 5, 1, null)", (alice,)
    )
    as_admin(cur)
    cur.execute(
        "select backfill_until, backfill_done_at is not null, backfill_read, backfill_found, error "
        "from public.mail_gmail where user_id = %s",
        (alice,),
    )
    until, done, read, found, error = cur.fetchone()
    assert until.isoformat().startswith("2026-08-01") and done and (read, found) == (17, 4)
    assert error is None


def test_une_autre_boite_repart_de_zero(db, people):
    alice, _ = people
    cur = db.cursor()
    save(cur, alice)
    as_admin(cur)
    cur.execute(
        "update public.mail_gmail set backfill_until = now(), backfill_read = 40 "
        "where user_id = %s",
        (alice,),
    )
    cur.execute(
        "insert into public.mail_source (user_id, channel, cursor_at) values (%s, 'gmail', now())",
        (alice,),
    )
    save(cur, alice, SEALED_2, address="alice.pro@gmail.com")
    as_admin(cur)
    cur.execute(
        "select address, backfill_until, backfill_read from public.mail_gmail where user_id = %s",
        (alice,),
    )
    assert cur.fetchone() == ("alice.pro@gmail.com", None, 0)
    cur.execute(
        "select cursor_at from public.mail_source where user_id = %s and channel = 'gmail'",
        (alice,),
    )
    assert cur.fetchone() == (None,)
    # Le jeton de l'ancienne boîte part en révocation ; la nouvelle garde le sien.
    cur.execute("select token_sealed from public.mail_gmail_revoke where user_id = %s", (alice,))
    assert cur.fetchall() == [(SEALED,)]


def test_une_erreur_garde_les_empreintes_et_une_boite_a_reconnecter_n_est_plus_lue(db, people):
    alice, bob = people
    cur = db.cursor()
    save(cur, alice)
    save(cur, bob, address="bob@gmail.com")
    key = "a" * 64
    as_service(cur)
    cur.execute("select public.mail_gmail_progress(%s, p_seen => %s)", (alice, [key]))
    cur.execute("select public.mail_gmail_progress(%s, p_error => 'x')", (alice,))
    cur.execute(
        "select public.mail_gmail_progress(%s, p_error => 'retirée', p_reconnect => true)", (bob,)
    )
    as_admin(cur)
    cur.execute("select backfill_seen from public.mail_gmail where user_id = %s", (alice,))
    assert cur.fetchone() == ([key],)
    cur.execute("update public.llm_job set status = 'done' where kind = 'mail_gmail'")
    as_service(cur)
    cur.execute("select user_id::text from public.mail_gmail_accounts()")
    readable = {r[0] for r in cur.fetchall()}
    assert alice in readable and bob not in readable
    cur.execute("select user_id::text from public.mail_gmail_accounts(%s)", (alice,))
    assert cur.fetchall() == [(alice,)]
    cur.execute("select public.mail_gmail_enqueue()")
    assert jobs(cur, bob) == [("sdk", "done")]  # rien de neuf pour Bob
    # Bob reconnecte : il est relu.
    save(cur, bob, SEALED_2, "bob@gmail.com")
    as_admin(cur)
    cur.execute("select reconnect from public.mail_gmail where user_id = %s", (bob,))
    assert cur.fetchone() == (False,)
