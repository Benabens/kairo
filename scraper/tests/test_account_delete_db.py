"""Tests SQL de la suppression d'un compte (migration 209) : `kairo_delete_own_account(jeton)`
efface le compte appelant et tout ce qui est à lui, jamais rien d'un autre compte ; elle marche
sans abonnement (paywall allumé) ; son accès Gmail reste en file de révocation ; elle refuse sans
le jeton serveur de la route, s'il reste un fichier du compte, et pour le compte propriétaire ; un
visiteur ne peut pas l'appeler. Les captures de l'exécuteur s'effacent par leur compte seul.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os
import uuid

import pytest

from tests.pgtenancy import as_admin, as_anon, as_owner, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
SECRET = "jeton-serveur-de-test"
DELETE = "select public.kairo_delete_own_account(%s)"
TOKEN = "v1.AAAAAAAAAAAAAAAA." + "x" * 40  # forme d'un jeton scellé (177)
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

# Une table par famille : par user_id (boucle de la 209), par owner_id (cascade d'auth.users),
# et une offre privée ajoutée par le compte (cascade elle aussi).
COUNTS = {
    "auth": "select count(*) from auth.users where id = %s",
    "todo": "select count(*) from public.todo where user_id = %s",
    "subscription": "select count(*) from public.subscription where user_id = %s",
    "application": "select count(*) from public.application where user_id = %s",
    "person": "select count(*) from reseau.person where owner_id = %s",
    "offer": "select count(*) from public.opportunity where added_by = %s",
}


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
    """Alice part, Bob reste ; chacun a une ligne dans chaque famille. Paywall allumé, sans
    abonnement en cours pour Alice."""
    cur = db.cursor()
    alice, bob = make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")
    as_admin(cur)
    cur.execute("update public.kairo_config set paywall = true where true")
    cur.execute("insert into public.billing_secret (value) values (%s)", (SECRET,))
    for user in (alice, bob):
        opp = str(uuid.uuid4())
        cur.execute("insert into public.todo (user_id, text) values (%s, 'Relancer Léa')", (user,))
        cur.execute(
            "insert into public.subscription (user_id, plan, status) "
            "values (%s, 'free', 'canceled')",
            (user,),
        )
        cur.execute(
            "insert into public.opportunity "
            "(id, dedupe_hash, space, kind, title, company, source, added_by) "
            "values (%s, %s, 'internship', 'internship', 'SWE Intern', 'Acme', 'manual', %s)",
            (opp, f"del-{opp}", user),
        )
        cur.execute(
            "insert into public.application (user_id, opportunity_id, status) "
            "values (%s, %s, 'saved')",
            (user, opp),
        )
        cur.execute("insert into reseau.person (owner_id, slug) values (%s, 'lea-martin')", (user,))
        cur.execute(
            "insert into public.mail_gmail (user_id, token_sealed) values (%s, %s)", (user, TOKEN)
        )
    return alice, bob


def counts(cur, user: str) -> dict[str, int]:
    as_admin(cur)
    out = {}
    for name, sql in COUNTS.items():
        cur.execute(sql, (user,))
        out[name] = int(cur.fetchone()[0])
    return out


def test_le_compte_appelant_disparait_et_l_autre_reste(db, people):
    alice, bob = people
    cur = db.cursor()
    assert set(counts(cur, alice).values()) == {1}
    as_user(cur, alice, "alice@example.org")
    cur.execute(DELETE, (SECRET,))
    assert set(counts(cur, alice).values()) == {0}
    assert set(counts(cur, bob).values()) == {1}
    # L'accès Google d'Alice reste à révoquer par le worker (177 : table sans clé étrangère).
    cur.execute("select count(*) from public.mail_gmail_revoke where user_id = %s", (alice,))
    assert cur.fetchone()[0] == 1


def refused(db, cur, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        db.cursor().execute(DELETE, (SECRET if why != "jeton invalide" else "faux",))


def test_sans_le_jeton_serveur_rien_n_est_efface(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice, "alice@example.org")
    refused(db, cur, "jeton invalide")
    assert set(counts(cur, alice).values()) == {1}


def test_s_il_reste_un_fichier_du_compte_rien_n_est_efface(db, people):
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "insert into storage.objects (bucket_id, name) values ('interview-files', %s)",
        (f"{alice}/{uuid.uuid4()}/capture.png",),
    )
    as_user(cur, alice, "alice@example.org")
    refused(db, cur, "des fichiers du compte restent")
    assert set(counts(cur, alice).values()) == {1}


def test_une_capture_de_veille_restante_bloque_aussi(db, people):
    """222 : le bucket des captures de veille compte comme les autres."""
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "insert into storage.objects (bucket_id, name) values ('skill-post-images', %s)",
        (f"{alice}/{uuid.uuid4()}.png",),
    )
    as_user(cur, alice, "alice@example.org")
    refused(db, cur, "des fichiers du compte restent")
    assert set(counts(cur, alice).values()) == {1}


def test_le_compte_proprietaire_ne_se_supprime_pas(db, people):
    cur = db.cursor()
    as_owner(cur)
    refused(db, cur, "compte propriétaire")


def test_un_visiteur_ne_peut_pas_l_appeler(db, people):
    import psycopg

    cur = db.cursor()
    as_anon(cur)
    with pytest.raises(psycopg.errors.InsufficientPrivilege), db.transaction():
        db.cursor().execute(DELETE, (SECRET,))


def test_un_compte_n_efface_que_ses_captures(db, people):
    alice, bob = people
    cur = db.cursor()
    as_admin(cur)
    for user in (alice, bob):
        cur.execute(
            "insert into storage.objects (bucket_id, name) values ('apply-captures', %s)",
            (f"{user}/{uuid.uuid4()}/step-1.png",),
        )
    as_user(cur, alice, "alice@example.org")
    cur.execute("delete from storage.objects where bucket_id = 'apply-captures'")
    assert cur.rowcount == 1
    as_admin(cur)
    cur.execute(
        "select split_part(name, '/', 1) from storage.objects where bucket_id = 'apply-captures'"
    )
    assert [row[0] for row in cur.fetchall()] == [bob]


# --- 240 : suppression par le propriétaire (page admin) et journal ---------------------------

BEGIN = "select public.kairo_owner_delete_begin(%s, %s)"
AS_OWNER = "select public.kairo_delete_account_as_owner(%s, %s)"


def test_la_suppression_par_soi_meme_est_notee_au_journal(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice, "alice@example.org")
    cur.execute(DELETE, (SECRET,))
    as_admin(cur)
    cur.execute("select actor, finished_at is not null from public.account_deletion where account_id = %s", (alice,))
    assert cur.fetchone() == ("self", True)


def test_le_proprietaire_supprime_un_compte_en_deux_temps(db, people):
    alice, bob = people
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "update public.subscription set stripe_customer_id = 'cus_a', stripe_subscription_id = 'sub_a', "
        "status = 'active' where user_id = %s",
        (alice,),
    )
    as_owner(cur)
    cur.execute(BEGIN, (alice, SECRET))
    info = cur.fetchone()[0]
    assert info == {"email": "alice@example.org", "stripe_customer_id": "cus_a", "stripe_subscription_id": "sub_a", "status": "active"}
    cur.execute(AS_OWNER, (alice, SECRET))
    assert set(counts(cur, alice).values()) == {0}
    assert set(counts(cur, bob).values()) == {1}
    cur.execute("select count(*) from public.mail_gmail_revoke where user_id = %s", (alice,))
    assert cur.fetchone()[0] == 1
    cur.execute("select actor, finished_at is not null from public.account_deletion where account_id = %s", (alice,))
    assert cur.fetchone() == ("owner", True)


def owner_refused(db, sql: str, args: tuple, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        db.cursor().execute(sql, args)


def test_sans_etape_1_ou_apres_15_minutes_le_proprietaire_ne_supprime_rien(db, people):
    alice, _ = people
    cur = db.cursor()
    as_owner(cur)
    owner_refused(db, AS_OWNER, (alice, SECRET), "non commencée ou expirée")
    cur.execute(BEGIN, (alice, SECRET))
    as_admin(cur)
    cur.execute("update public.account_deletion set started_at = now() - interval '16 minutes' where account_id = %s", (alice,))
    as_owner(cur)
    owner_refused(db, AS_OWNER, (alice, SECRET), "non commencée ou expirée")
    assert set(counts(cur, alice).values()) == {1}


def test_un_compte_ordinaire_ne_peut_ni_commencer_ni_supprimer_un_autre(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, bob, "bob@example.org")
    owner_refused(db, BEGIN, (alice, SECRET), "réservé au propriétaire")
    owner_refused(db, AS_OWNER, (alice, SECRET), "réservé au propriétaire")
    assert set(counts(cur, alice).values()) == {1}


def test_le_proprietaire_ne_se_supprime_pas_et_le_jeton_est_exige(db, people):
    alice, _ = people
    cur = db.cursor()
    as_admin(cur)
    cur.execute("select public.kairo_owner_id()")
    owner = cur.fetchone()[0]
    as_owner(cur)
    owner_refused(db, BEGIN, (owner, SECRET), "compte propriétaire")
    owner_refused(db, BEGIN, (alice, "faux"), "jeton invalide")


def test_le_journal_et_l_effacement_brut_sont_fermes_a_l_api(db, people):
    import psycopg

    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice, "alice@example.org")
    for sql, args in (
        ("select * from public.account_deletion", ()),
        ("select public.kairo_account_erase(%s)", (alice,)),
    ):
        with pytest.raises(psycopg.errors.InsufficientPrivilege), db.transaction():
            db.cursor().execute(sql, args)


def test_le_proprietaire_ne_voit_les_fichiers_que_du_compte_qu_il_supprime(db, people):
    alice, bob = people
    cur = db.cursor()
    as_admin(cur)
    for user in (alice, bob):
        cur.execute(
            "insert into storage.objects (bucket_id, name) values ('apply-documents', %s)",
            (f"{user}/cv.pdf",),
        )
    as_owner(cur)
    cur.execute("select count(*) from storage.objects where bucket_id = 'apply-documents'")
    assert cur.fetchone()[0] == 0  # rien en temps normal
    cur.execute(BEGIN, (alice, SECRET))
    cur.execute("select split_part(name, '/', 1) from storage.objects where bucket_id = 'apply-documents'")
    assert [row[0] for row in cur.fetchall()] == [alice]
    cur.execute("delete from storage.objects where bucket_id = 'apply-documents'")
    assert cur.rowcount == 1
    as_admin(cur)
    cur.execute("select split_part(name, '/', 1) from storage.objects where bucket_id = 'apply-documents'")
    assert [row[0] for row in cur.fetchall()] == [bob]
