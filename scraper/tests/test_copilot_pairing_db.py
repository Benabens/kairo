"""Tests SQL de l'appairage de l'extension (migration 087) : un code à usage unique, affiché
dans l'app où la personne est déjà connectée, contre la session de l'extension.

Ce que la base garantit seule, quel que soit l'appelant : le code n'est gardé que haché, il
vit cinq minutes, il ne sert qu'une fois, cinq essais faux le tuent, il donne la session de
SON compte et d'aucun autre, et une extension connectée se déconnecte depuis l'app.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import hashlib
import os
import uuid

import pytest

from tests.pgtenancy import (
    OWNER_EMAIL,
    OWNER_ID,
    _become,
    as_admin,
    as_anon,
    as_owner,
    as_service,
    as_user,
    make_user,
)

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

ALICE_EMAIL = "alice@example.org"


def h(verifier: str) -> str:
    return hashlib.sha256(verifier.encode()).hexdigest()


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
    return make_user(cur, ALICE_EMAIL)


def refused(db, sql: str, params: tuple = (), *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        db.cursor().execute(sql, params)


def start(cur, selector: str = "K7Q", verifier: str = "F2MXW") -> str:
    cur.execute(
        "select id::text from public.copilot_pairing_start(%s, %s)", (selector, h(verifier))
    )
    return cur.fetchone()[0]


def redeem(cur, selector: str = "K7Q", verifier: str = "F2MXW"):
    """Ce que fait la fonction qui crée la session (clé de service) : rend la ligne, ou rien."""
    as_service(cur)
    cur.execute(
        "select pairing_id::text, user_id::text, email from public.copilot_pairing_redeem(%s, %s)",
        (selector, h(verifier)),
    )
    return cur.fetchone()


def row(cur, pairing: str) -> dict:
    as_admin(cur)
    cur.execute(
        "select attempts, redeemed_at is not null, revoked_at is not null, session_id::text, "
        "verifier_hash, extract(epoch from expires_at - created_at)::int "
        "from public.copilot_pairing where id = %s",
        (pairing,),
    )
    attempts, redeemed, revoked, session, verifier_hash, ttl = cur.fetchone()
    return {
        "attempts": attempts,
        "redeemed": redeemed,
        "revoked": revoked,
        "session": session,
        "verifier_hash": verifier_hash,
        "ttl": ttl,
    }


# --------------------------------------------------------------------------- #
# Demander un code
# --------------------------------------------------------------------------- #
def test_un_code_nait_pour_le_compte_connecte_hache_et_pour_cinq_minutes(db):
    cur = db.cursor()
    as_owner(cur)
    pairing = start(cur)
    r = row(cur, pairing)
    assert (r["ttl"], r["attempts"], r["redeemed"], r["revoked"]) == (300, 0, False, False)
    # Seule l'empreinte de la partie secrète est gardée : jamais le code.
    assert r["verifier_hash"] == h("F2MXW") and "F2MXW" not in r["verifier_hash"]
    cur.execute("select user_id::text from public.copilot_pairing where id = %s", (pairing,))
    assert cur.fetchone() == (OWNER_ID,)


def test_sans_session_pas_de_code(db):
    cur = db.cursor()
    as_anon(cur)
    refused(
        db, "select public.copilot_pairing_start('K7Q', %s)", (h("F2MXW"),), why="permission denied"
    )


def test_une_extension_ne_peut_pas_en_appairer_une_autre(db):
    # Un jeton d'extension volé ne doit pas pouvoir se fabriquer une seconde session, qui
    # survivrait à la déconnexion de la première : un code ne se demande que depuis le site.
    cur = db.cursor()
    _pairing, session = connect(cur)
    _become(cur, "authenticated", {"role": "authenticated", "sub": OWNER_ID, "session_id": session})
    refused(
        db,
        "select public.copilot_pairing_start('BBB', %s)",
        (h("22222"),),
        why="depuis Kairo",
    )
    # Même une fois déconnectée.
    as_owner(cur)
    cur.execute("select public.copilot_pairing_revoke(%s)", (_pairing,))
    _become(cur, "authenticated", {"role": "authenticated", "sub": OWNER_ID, "session_id": session})
    refused(
        db,
        "select public.copilot_pairing_start('BBB', %s)",
        (h("22222"),),
        why="depuis Kairo",
    )


def test_un_code_mal_forme_est_refuse(db):
    cur = db.cursor()
    as_owner(cur)
    for selector, verifier_hash in (
        ("k7q", h("x")),
        ("K7", h("x")),
        ("K7QF", h("x")),
        ("K7Q", "abc"),
    ):
        refused(
            db,
            "select public.copilot_pairing_start(%s, %s)",
            (selector, verifier_hash),
            why="copilot_pairing",
        )


def test_un_nouveau_code_tue_le_precedent(db):
    cur = db.cursor()
    as_owner(cur)
    first = start(cur, "AAA", "11111")
    as_owner(cur)
    start(cur, "BBB", "22222")
    assert row(cur, first)["revoked"] is True
    assert redeem(cur, "AAA", "11111") is None
    assert redeem(cur, "BBB", "22222")[1] == OWNER_ID


def test_dix_codes_par_heure_et_par_compte_pas_plus(db):
    cur = db.cursor()
    for i in range(10):
        as_owner(cur)
        start(cur, f"A{i}A", "11111")
    as_owner(cur)
    refused(
        db,
        "select public.copilot_pairing_start('ZZZ', %s)",
        (h("11111"),),
        why="trop de codes",
    )


def test_deux_codes_vivants_n_ont_jamais_le_meme_debut(db, alice):
    cur = db.cursor()
    as_owner(cur)
    start(cur, "K7Q", "11111")
    as_user(cur, alice, ALICE_EMAIL)
    # L'app en tire un autre (23505) : le début du code désigne UNE ligne.
    refused(
        db,
        "select public.copilot_pairing_start('K7Q', %s)",
        (h("22222"),),
        why="copilot_pairing_live_selector",
    )


def test_un_code_expire_libere_son_debut(db, alice):
    cur = db.cursor()
    as_owner(cur)
    old = start(cur, "K7Q", "11111")
    as_admin(cur)
    cur.execute(
        "update public.copilot_pairing set expires_at = now() - interval '1 second' where id = %s",
        (old,),
    )
    as_user(cur, alice, ALICE_EMAIL)
    start(cur, "K7Q", "22222")
    assert redeem(cur, "K7Q", "22222")[1] == alice


# --------------------------------------------------------------------------- #
# Échanger le code
# --------------------------------------------------------------------------- #
def test_le_bon_code_rend_le_compte_qui_l_a_demande_une_seule_fois(db):
    cur = db.cursor()
    as_owner(cur)
    pairing = start(cur)
    assert redeem(cur) == (pairing, OWNER_ID, OWNER_EMAIL)
    assert row(cur, pairing)["redeemed"] is True
    # Réutilisé : rien.
    assert redeem(cur) is None


def test_le_code_d_un_compte_ne_donne_jamais_un_autre_compte(db, alice):
    cur = db.cursor()
    as_owner(cur)
    start(cur, "AAA", "11111")
    as_user(cur, alice, ALICE_EMAIL)
    theirs = start(cur, "BBB", "22222")
    # Le code d'Alice ouvre la session d'Alice — quel que soit celui qui le tape.
    assert redeem(cur, "BBB", "22222") == (theirs, alice, ALICE_EMAIL)
    # Le début de l'un avec la fin de l'autre : rien.
    assert redeem(cur, "AAA", "22222") is None


def test_seule_la_cle_de_service_echange_un_code(db, alice):
    cur = db.cursor()
    as_owner(cur)
    start(cur)
    for become in (as_anon, as_owner, lambda c: as_user(c, alice, ALICE_EMAIL)):
        become(cur)
        refused(
            db,
            "select * from public.copilot_pairing_redeem('K7Q', %s)",
            (h("F2MXW"),),
            why="permission denied",
        )


def test_un_code_expire_ne_vaut_plus_rien(db):
    cur = db.cursor()
    as_owner(cur)
    pairing = start(cur)
    as_admin(cur)
    cur.execute("update public.copilot_pairing set expires_at = now() where id = %s", (pairing,))
    assert redeem(cur) is None
    assert row(cur, pairing)["redeemed"] is False


def test_cinq_essais_faux_tuent_le_code_meme_pour_le_bon(db):
    cur = db.cursor()
    as_owner(cur)
    pairing = start(cur)
    for i in range(5):
        assert redeem(cur, "K7Q", f"0000{i}") is None
    assert row(cur, pairing)["attempts"] == 5
    # Force brute : le sixième essai est le BON code, et il est refusé.
    assert redeem(cur) is None
    assert row(cur, pairing)["redeemed"] is False


def test_un_essai_sur_un_debut_inconnu_ne_touche_a_rien(db):
    cur = db.cursor()
    as_owner(cur)
    pairing = start(cur)
    assert redeem(cur, "ZZZ", "F2MXW") is None
    assert row(cur, pairing)["attempts"] == 0


# --------------------------------------------------------------------------- #
# L'extension connectée : la voir, la déconnecter
# --------------------------------------------------------------------------- #
def connect(cur, user_id: str = OWNER_ID, selector: str = "K7Q") -> tuple[str, str]:
    """Un code demandé, échangé, et la session de l'extension rattachée (comme la fonction)."""
    as_user(cur, user_id, OWNER_EMAIL if user_id == OWNER_ID else ALICE_EMAIL)
    pairing = start(cur, selector, "F2MXW")
    assert redeem(cur, selector, "F2MXW")[0] == pairing
    session = str(uuid.uuid4())
    as_admin(cur)
    cur.execute("insert into auth.sessions (id, user_id) values (%s, %s)", (session, user_id))
    as_service(cur)
    cur.execute("select public.copilot_pairing_bind(%s, %s)", (pairing, session))
    assert cur.fetchone() == (True,)
    return pairing, session


def test_chacun_ne_voit_que_ses_extensions_et_jamais_l_empreinte(db, alice):
    cur = db.cursor()
    mine, _ = connect(cur)
    theirs, _ = connect(cur, alice, "BBB")
    as_owner(cur)
    cur.execute("select id::text, redeemed_at is not null from public.copilot_pairing")
    assert cur.fetchall() == [(mine, True)]
    for column in ("verifier_hash", "selector", "session_id", "attempts"):
        refused(db, f"select {column} from public.copilot_pairing", why="permission denied")
    # Ni écriture directe : tout passe par les fonctions.
    for sql in (
        "update public.copilot_pairing set revoked_at = null",
        "delete from public.copilot_pairing",
        "insert into public.copilot_pairing (selector, verifier_hash, expires_at) "
        "values ('AAA', repeat('a', 64), now() + interval '1 hour')",
    ):
        refused(db, sql, why="permission denied")
    as_anon(cur)
    refused(db, "select id from public.copilot_pairing", why="permission denied")


def test_la_session_ne_se_rattache_qu_a_un_code_echange_et_une_fois(db):
    cur = db.cursor()
    as_owner(cur)
    pending = start(cur)
    other = str(uuid.uuid4())
    as_service(cur)
    # Un code encore en attente : rien à rattacher — et la fonction le SAIT (faux).
    cur.execute("select public.copilot_pairing_bind(%s, %s)", (pending, other))
    assert cur.fetchone() == (False,)
    assert row(cur, pending)["session"] is None
    pairing, session = connect(cur, selector="BBB")
    as_service(cur)
    cur.execute("select public.copilot_pairing_bind(%s, %s)", (pairing, other))
    assert cur.fetchone() == (False,)
    assert row(cur, pairing)["session"] == session
    as_owner(cur)
    refused(
        db,
        "select public.copilot_pairing_bind(%s, %s)",
        (pairing, other),
        why="permission denied",
    )


def test_un_code_revoque_entre_l_echange_et_le_rattachement_ne_garde_pas_de_session(db):
    # La personne clique « Déconnecter » pendant que la session se crée : le rattachement
    # échoue, la fonction le voit et ferme la session au lieu de la rendre.
    cur = db.cursor()
    as_owner(cur)
    pairing = start(cur)
    assert redeem(cur)[0] == pairing
    as_owner(cur)
    cur.execute("select public.copilot_pairing_revoke(%s)", (pairing,))
    as_service(cur)
    cur.execute("select public.copilot_pairing_bind(%s, %s)", (pairing, str(uuid.uuid4())))
    assert cur.fetchone() == (False,)


def test_une_extension_n_est_dite_connectee_qu_une_fois_sa_session_rattachee(db):
    cur = db.cursor()
    as_owner(cur)
    half = start(cur, "AAA", "11111")
    assert redeem(cur, "AAA", "11111")[0] == half  # échangé, mais la session n'a pas pu naître
    done, _ = connect(cur, selector="BBB")
    as_owner(cur)
    cur.execute(
        "select id::text from public.copilot_pairing "
        "where connected_at is not null and revoked_at is null"
    )
    assert cur.fetchall() == [(done,)]


def test_deconnecter_ferme_la_session_de_l_extension_et_elle_seule(db):
    cur = db.cursor()
    pairing, session = connect(cur)
    site = str(uuid.uuid4())
    as_admin(cur)
    cur.execute("insert into auth.sessions (id, user_id) values (%s, %s)", (site, OWNER_ID))
    as_owner(cur)
    cur.execute("select public.copilot_pairing_revoke(%s)", (pairing,))
    assert cur.fetchone() == (True,)
    assert row(cur, pairing)["revoked"] is True
    as_admin(cur)
    cur.execute("select id::text from auth.sessions where user_id = %s", (OWNER_ID,))
    # La session du site reste ; celle de l'extension n'existe plus (ses jetons avec elle).
    assert cur.fetchall() == [(site,)]
    # Redemandé : rien à faire.
    as_owner(cur)
    cur.execute("select public.copilot_pairing_revoke(%s)", (pairing,))
    assert cur.fetchone() == (False,)


def test_on_ne_deconnecte_pas_l_extension_d_un_autre(db, alice):
    cur = db.cursor()
    pairing, session = connect(cur)
    as_user(cur, alice, ALICE_EMAIL)
    cur.execute("select public.copilot_pairing_revoke(%s)", (pairing,))
    assert cur.fetchone() == (False,)
    assert row(cur, pairing)["revoked"] is False
    as_admin(cur)
    cur.execute("select count(*) from auth.sessions where id = %s", (session,))
    assert cur.fetchone() == (1,)
    as_anon(cur)
    refused(db, "select public.copilot_pairing_revoke(%s)", (pairing,), why="permission denied")


def test_une_session_revoquee_se_reconnait_a_son_jeton(db, alice):
    cur = db.cursor()
    pairing, session = connect(cur)

    def revoked(session_id: str | None, user_id: str = OWNER_ID) -> bool:
        claims = {"role": "authenticated", "sub": user_id}
        _become(cur, "authenticated", claims | ({"session_id": session_id} if session_id else {}))
        cur.execute("select public.copilot_session_revoked()")
        return cur.fetchone()[0]

    assert revoked(session) is False
    as_owner(cur)
    cur.execute("select public.copilot_pairing_revoke(%s)", (pairing,))
    assert revoked(session) is True
    # La session du site (jamais appairée), un jeton sans session, une valeur illisible : non.
    assert revoked(str(uuid.uuid4())) is False
    assert revoked(None) is False
    assert revoked("pas-un-uuid") is False


def test_fermer_depuis_le_panneau_deconnecte_la_session_qui_le_demande(db):
    cur = db.cursor()
    pairing, session = connect(cur)
    _become(cur, "authenticated", {"role": "authenticated", "sub": OWNER_ID, "session_id": session})
    cur.execute("select public.copilot_pairing_close()")
    assert cur.fetchone() == (True,)
    assert row(cur, pairing)["revoked"] is True
    as_admin(cur)
    cur.execute("select count(*) from auth.sessions where id = %s", (session,))
    assert cur.fetchone() == (0,)
    # La session du site, elle, n'a rien à fermer.
    _become(
        cur,
        "authenticated",
        {"role": "authenticated", "sub": OWNER_ID, "session_id": str(uuid.uuid4())},
    )
    cur.execute("select public.copilot_pairing_close()")
    assert cur.fetchone() == (False,)
