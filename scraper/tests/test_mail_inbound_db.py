"""Tests SQL de l'adresse de suivi (migration 156) : les comptes sans boîte connectée font
suivre leurs messages de recruteurs à une adresse secrète ; Resend les reçoit, le webhook de
l'app (signature vérifiée) les annonce à la base par un jeton partagé — jamais la clé
service-role sur Vercel — et la base met en file l'IDENTIFIANT Resend du message, rien de son
contenu. Le worker relit le message chez Resend au moment de le lire.

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os
import re
from datetime import UTC, datetime

import pytest

from tests.pgtenancy import OWNER_ID, as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")
SECRET = "s3cr3t-partage-entre-le-webhook-et-la-base"
AT = datetime(2026, 10, 20, 8, 0, tzinfo=UTC)


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    cur = conn.cursor()
    as_admin(cur)
    cur.execute("insert into public.mail_inbound_secret (value) values (%s)", (SECRET,))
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


def address(cur, user: str) -> str:
    as_user(cur, user)
    cur.execute("select public.mail_inbound_address()")
    return cur.fetchone()[0]


def accept(
    cur,
    token: str | None,
    *,
    secret: str = SECRET,
    email_id: str = "4ef9a417-02e9-4d39",
    sender: str = "no-reply@greenhouse.io",
    subject: str = "Your application",
) -> str:
    as_anon(cur)
    to = [f"{token}@suivi.kairocareer.app"] if token else ["someone@suivi.kairocareer.app"]
    cur.execute(
        "select public.mail_inbound_accept(%s, %s, %s, %s, %s, %s)",
        (secret, to, email_id, AT, sender, subject),
    )
    return cur.fetchone()[0]


def jobs(cur, user: str) -> list[tuple]:
    as_admin(cur)
    cur.execute(
        "select backend, status, payload ? 'again' from public.llm_job "
        "where user_id = %s and kind = 'mail_classify' order by created_at",
        (user,),
    )
    return cur.fetchall()


def queued(cur, user: str) -> list[str]:
    as_admin(cur)
    cur.execute(
        "select resend_id from public.mail_inbound_queue where user_id = %s order by created_at",
        (user,),
    )
    return [r[0] for r in cur.fetchall()]


def test_chacun_son_adresse_secrete(db, people):
    alice, bob = people
    cur = db.cursor()
    a = address(cur, alice)
    assert re.fullmatch(r"[a-z0-9]{32}", a)
    assert address(cur, alice) == a  # la même tant qu'elle n'est pas changée
    b = address(cur, bob)
    assert b != a
    as_user(cur, alice)
    cur.execute("select public.mail_inbound_rotate()")
    assert cur.fetchone()[0] not in (a, b)
    as_user(cur, bob)
    cur.execute("select count(*) from public.mail_inbound")
    assert cur.fetchone() == (1,)
    refused(
        db,
        lambda c: (as_anon(c), c.execute("select public.mail_inbound_address()")),
        why="permission denied",
    )


def test_un_message_recu_met_son_identifiant_en_file_et_rien_d_autre(db, people):
    alice, _ = people
    cur = db.cursor()
    token = address(cur, alice)
    assert accept(cur, token) == "queued"
    assert accept(cur, token, email_id="5aa1-22") == "queued"
    assert accept(cur, token, email_id="5aa1-22") == "queued"  # renvoyé par Resend : une fois
    assert queued(cur, alice) == ["4ef9a417-02e9-4d39", "5aa1-22"]
    assert jobs(cur, alice) == [("sdk", "queued", False)]  # un seul job ouvert pour le compte
    # La file ne garde ni expéditeur, ni objet, ni corps.
    cur.execute(
        "select column_name from information_schema.columns where table_schema = 'public' "
        "and table_name = 'mail_inbound_queue' order by 1"
    )
    assert [c for (c,) in cur.fetchall()] == [
        "created_at",
        "id",
        "received_at",
        "resend_id",
        "user_id",
    ]


def test_le_proprietaire_est_lu_par_son_abonnement(db):
    cur = db.cursor()
    token = address(cur, OWNER_ID)
    accept(cur, token)
    assert jobs(cur, OWNER_ID) == [("claude-cli", "queued", False)]


def test_sans_le_jeton_partage_ou_sans_adresse_connue_rien_n_entre(db, people):
    alice, _ = people
    cur = db.cursor()
    token = address(cur, alice)
    refused(db, lambda c: accept(c, token, secret="faux"), why="refus")
    assert accept(cur, None) == "unknown"
    assert queued(cur, alice) == []
    # Ni un compte ni le worker n'appellent la réception à la place du webhook.
    refused(
        db,
        lambda c: (as_user(c, alice), c.execute("select * from public.mail_inbound_queue")),
        why="permission denied",
    )


def test_un_message_pendant_la_lecture_relance_le_job(db, people):
    alice, _ = people
    cur = db.cursor()
    token = address(cur, alice)
    accept(cur, token)
    as_admin(cur)
    cur.execute(
        "update public.llm_job set status = 'running' "
        "where user_id = %s and kind = 'mail_classify'",
        (alice,),
    )
    accept(cur, token, email_id="second-1")
    assert jobs(cur, alice) == [("sdk", "running", True)]


def test_le_code_de_confirmation_de_gmail_est_montre_a_la_personne(db, people):
    alice, bob = people
    cur = db.cursor()
    token = address(cur, alice)
    got = accept(
        cur,
        token,
        sender="forwarding-noreply@google.com",
        subject="(#123456789) Confirmation de transfert Gmail - Recevoir les e-mails de alice",
    )
    assert got == "confirmation"
    assert queued(cur, alice) == []
    as_user(cur, alice)
    cur.execute("select confirm_code from public.mail_inbound")
    assert cur.fetchone() == ("123456789",)
    as_user(cur, bob)
    cur.execute("select count(*) from public.mail_inbound where confirm_code is not null")
    assert cur.fetchone() == (0,)


def test_au_dela_de_200_messages_par_jour_le_reste_est_ignore(db, people):
    alice, _ = people
    cur = db.cursor()
    token = address(cur, alice)
    as_admin(cur)
    cur.execute(
        "update public.mail_inbound set day = current_date, day_count = 200 where user_id = %s",
        (alice,),
    )
    assert accept(cur, token) == "over"
    assert queued(cur, alice) == []


def test_le_worker_prend_puis_efface_la_file_d_un_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    accept(cur, address(cur, alice))
    accept(cur, address(cur, bob), email_id="bob-1")
    as_service(cur, alice)
    cur.execute("select resend_id from public.mail_inbound_pending(%s, 10)", (alice,))
    assert cur.fetchall() == [("4ef9a417-02e9-4d39",)]
    cur.execute("select public.mail_inbound_done(%s, %s)", (alice, ["4ef9a417-02e9-4d39"]))
    assert queued(cur, alice) == [] and queued(cur, bob) == ["bob-1"]


def test_les_autres_types_de_job_restent_admis(db):
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "select pg_get_constraintdef(oid) from pg_constraint where conname = 'llm_job_kind_check'"
    )
    definition = cur.fetchone()[0]
    for kind in ("score", "rerank", "capture_extract", "mail_classify"):
        assert f"'{kind}'" in definition


def test_le_retour_arriere_puis_la_migration_gardent_les_autres_types(db):
    from pathlib import Path

    root = Path(__file__).resolve().parents[2] / "supabase"
    cur = db.cursor()
    as_admin(cur)

    def kinds() -> str:
        cur.execute(
            "select pg_get_constraintdef(oid) from pg_constraint "
            "where conname = 'llm_job_kind_check'"
        )
        return cur.fetchone()[0]

    cur.execute((root / "rollback" / "156_mail_inbound_down.sql").read_text())
    assert "'mail_classify'" not in kinds() and "'capture_extract'" in kinds()
    cur.execute((root / "migrations" / "156_mail_inbound.sql").read_text())
    assert "'mail_classify'" in kinds() and "'capture_extract'" in kinds() and "'score'" in kinds()
