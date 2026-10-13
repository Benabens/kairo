"""Bout en bout — l'alerte e-mail à travers un VRAI PostgREST, deux comptes.

Le vrai `alerts.send_alerts`, les vrais clients de `db.get_client`, la vraie vue
`my_opportunity`. Prouve ce que les règles pures ne peuvent pas : les filtres tels que
PostgREST les lit (offres récentes, note corrigée, copie cachée, offre écartée, ajout à la
main), ce que chaque compte reçoit, à quelle adresse, et qu'une offre ne part qu'une fois.

Mêmes variables et même base de répétition que tests/test_tenancy_rest.py (voir son
en-tête) ; sauté sans elles. Jamais la prod. Aucun e-mail ne part : `httpx.post` est remplacé.
"""

from __future__ import annotations

import os
from datetime import UTC, datetime, timedelta
from unittest import mock

import pytest

from tests.test_tenancy_rest import ALICE_EMAIL, ALICE_ID, DB_URL, OWNER_ID, REST_URL, jwt

pytestmark = pytest.mark.skipif(
    not (REST_URL and DB_URL), reason="KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL non définis"
)

NOW = datetime(2026, 10, 13, 6, 30, tzinfo=UTC)
RANKED = "rank-v2-test"
OWNER_TO = "owner-alerts@example.com"
BULK = 22


def ago(hours: float) -> str:
    return (NOW - timedelta(hours=hours)).isoformat()


# titre → (vue il y a … heures, note du propriétaire, barème de sa lecture, note d'Alice)
OFFERS: dict[str, tuple[float, int | None, str | None, int | None]] = {
    "Recent Intern": (10, 91, RANKED, 60),
    "Old Intern": (120, 95, RANKED, 97),
    "Raw Intern": (5, 88, None, None),
    "Kept Intern": (3, 85, RANKED, None),
    "Copy Intern": (4, 86, RANKED, None),
    "Seen Again Intern": (2, 84, RANKED, None),
    "Seen Before Intern": (72, 83, RANKED, None),
    "Dropped Intern": (6, 90, RANKED, None),
    "Own Intern": (6, 93, RANKED, None),
    "Low Intern": (6, 40, RANKED, 30),
    **{f"Bulk Intern {n:02d}": (8, 76, RANKED, None) for n in range(BULK)},
}


@pytest.fixture(scope="module")
def admin():
    psycopg = pytest.importorskip("psycopg")
    assert "127.0.0.1" in REST_URL or "localhost" in REST_URL, "passerelle locale seulement"
    conn = psycopg.connect(DB_URL, autocommit=True)
    cur = conn.cursor()
    cur.execute("select to_regclass('kairo_test.applied') is not null")
    assert cur.fetchone()[0], "base non créée par tests/pg/rest.sh : refus"

    def clean() -> None:
        cur.execute("truncate public.opportunity cascade")
        cur.execute("delete from public.scrape_run")
        cur.execute("delete from public.profile")
        cur.execute("delete from auth.users where id = %s", (ALICE_ID,))

    clean()
    cur.execute("update public.kairo_config set signup_open = true")
    cur.execute("insert into auth.users (id, email) values (%s, %s)", (ALICE_ID, ALICE_EMAIL))
    cur.execute("update public.kairo_config set signup_open = false")
    for uid, threshold in ((OWNER_ID, 75), (ALICE_ID, 50)):
        cur.execute(
            "insert into public.profile (user_id, headline, keywords, onboarded_at, "
            "alert_threshold) values (%s, 'Stage en informatique', %s, now(), %s)",
            (uid, ["software"], threshold),
        )
    ids: dict[str, str] = {}
    for n, (title, (hours, ben, version, alice)) in enumerate(OFFERS.items()):
        cur.execute(
            "insert into public.opportunity (space, kind, title, company, location, url, "
            "dedupe_hash, description, source, scraped_at, added_by) values ('internship', "
            "'internship', %s, 'Acme', 'Zurich, Switzerland', %s, %s, 'Texte.', "
            "'custom:rest-test', %s, %s) returning id",
            (
                title,
                f"https://jobs.example/al-{n}",
                f"al-rest-{n}",
                ago(hours),
                OWNER_ID if title == "Own Intern" else None,
            ),
        )
        ids[title] = cur.fetchone()[0]
        for uid, note in ((OWNER_ID, ben), (ALICE_ID, alice)):
            if note is not None:
                cur.execute(
                    "insert into public.opportunity_user (user_id, opportunity_id, score, "
                    "base_score, score_reason, score_version, rank_version, rule_action) "
                    "values (%s, %s, %s, %s, 'raison', 'llm-v1', %s, %s)",
                    (
                        uid,
                        ids[title],
                        note,
                        note,
                        version,
                        "drop" if title == "Dropped Intern" else "keep",
                    ),
                )
    # La même annonce sous deux sources : la copie pointe vers la ligne gardée (091).
    for copy, kept in (("Copy Intern", "Kept Intern"), ("Seen Before Intern", "Seen Again Intern")):
        cur.execute(
            "update public.opportunity set duplicate_of = %s where id = %s", (ids[kept], ids[copy])
        )
    # … et l'une des deux est déjà partie en alerte, sous sa première source.
    cur.execute(
        "update public.opportunity_user set alerted_at = %s where user_id = %s "
        "and opportunity_id = %s",
        (ago(48), OWNER_ID, ids["Seen Before Intern"]),
    )
    yield cur
    clean()
    conn.close()


@pytest.fixture(scope="module")
def clients():
    env = {
        "SUPABASE_URL": REST_URL,
        "SUPABASE_SERVICE_ROLE_KEY": jwt({"role": "service_role"}),
        "ALLOWED_EMAIL": "",
        "OWNER_EMAIL": "",
        "KAIRO_OWNER_EMAIL": "",
        "KAIRO_USER_EMAIL": "",
    }
    with mock.patch.dict(os.environ, env):
        import db

        yield {"ben": db.get_client(), "alice": db.get_client(acting_for=ALICE_ID)}


@pytest.fixture
def outbox():
    """Les e-mails qui seraient partis : aucun ne quitte la machine."""
    import alerts

    sent: list[dict] = []
    ok = mock.Mock(raise_for_status=lambda: None)
    env = {
        "RESEND_API_KEY": "re_test",
        "KAIRO_ALERT_TO": OWNER_TO,
        "KAIRO_APP_URL": "https://app.x",
    }
    with (
        mock.patch.dict(os.environ, env),
        mock.patch.object(
            alerts.httpx, "post", side_effect=lambda *a, **k: sent.append(k["json"]) or ok
        ),
    ):
        yield sent


def alerted(admin, user_id: str) -> set[str]:
    admin.execute(
        "select o.title from public.opportunity_user ou join public.opportunity o "
        "on o.id = ou.opportunity_id where ou.user_id = %s and ou.alerted_at is not null",
        (user_id,),
    )
    return {r[0] for r in admin.fetchall()}


def test_without_a_mail_key_nothing_is_sent_and_nothing_is_marked(admin, clients):
    import alerts

    with mock.patch.dict(os.environ, {"RESEND_API_KEY": ""}):
        assert alerts.send_alerts(clients["ben"], 75, now=NOW) == (0, [])
    assert alerted(admin, OWNER_ID) == {"Seen Before Intern"}


def test_an_alert_carries_only_recent_offers_one_per_posting_and_counts_the_rest(
    admin, clients, outbox
):
    import alerts

    assert alerts.send_alerts(clients["ben"], 75, now=NOW) == (2 + BULK, [])
    (mail,) = outbox
    text = mail["text"]
    assert mail["to"] == [OWNER_TO]
    assert mail["subject"] == f"Kairo : {2 + BULK} nouvelles offres à 75 ou plus"
    assert "Recent Intern" in text and "Kept Intern" in text
    assert text.count("Bulk Intern") == 18 and "Et 4 autres dans ton Inbox." in text
    for silent in (
        "Old Intern",  # vue il y a cinq jours : un arriéré ne part pas
        "Raw Intern",  # note pas encore corrigée par la faisabilité
        "Copy Intern",  # cachée derrière « Kept Intern »
        "Seen Again Intern",  # déjà annoncée sous sa première source
        "Dropped Intern",  # écartée par ses règles
        "Own Intern",  # il l'a ajoutée lui-même
        "Low Intern",
    ):
        assert silent not in text, silent
    # Tout ce qui est annoncé ou compté est marqué, et l'annonce déjà partie aussi : rien
    # ne revient demain. Ce qui attend (note brute) ou sort du champ reste intact.
    assert alerted(admin, OWNER_ID) == {
        "Recent Intern",
        "Kept Intern",
        "Seen Again Intern",
        "Seen Before Intern",
        *(f"Bulk Intern {n:02d}" for n in range(BULK)),
    }


def test_an_offer_is_never_announced_twice(admin, clients, outbox):
    import alerts

    assert alerts.send_alerts(clients["ben"], 75, now=NOW) == (0, [])
    assert outbox == []


def test_a_note_corrected_later_goes_out_while_the_offer_is_still_recent(admin, clients, outbox):
    import alerts

    admin.execute(
        "update public.opportunity_user set rank_version = %s where user_id = %s and "
        "opportunity_id = (select id from public.opportunity where title = 'Raw Intern')",
        (RANKED, OWNER_ID),
    )
    assert alerts.send_alerts(clients["ben"], 75, now=NOW) == (1, [])
    assert "Raw Intern" in outbox[0]["text"] and outbox[0]["subject"].startswith(
        "Kairo : 1 nouvelle offre"
    )


def test_a_new_account_gets_its_recent_offers_at_its_own_address_never_its_backlog(
    admin, clients, outbox
):
    import alerts

    assert alerts.send_alerts(clients["alice"], 50, now=NOW) == (1, [])
    (mail,) = outbox
    assert mail["to"] == [ALICE_EMAIL]  # KAIRO_ALERT_TO ne détourne que le courrier du propriétaire
    assert "Recent Intern" in mail["text"] and "Old Intern" not in mail["text"]
    assert alerted(admin, ALICE_ID) == {"Recent Intern"}
    assert "Recent Intern" in alerted(admin, OWNER_ID)  # chacun sa lecture


def test_the_scheduled_step_reads_the_account_threshold_and_updates_the_last_run(
    admin, clients, outbox
):
    import alerts

    admin.execute(
        "insert into public.scrape_run (started_at, finished_at, trigger, new_count, "
        "scored_count, alerts_sent, errors) values (now() - interval '5 minutes', now(), "
        "'cron', 3, 3, 0, '[]') returning id"
    )
    run_id = admin.fetchone()[0]
    admin.execute(
        "update public.opportunity_user set alerted_at = null where user_id = %s and "
        "opportunity_id = (select id from public.opportunity where title = 'Recent Intern')",
        (OWNER_ID,),
    )
    assert alerts.run(clients["ben"], now=NOW, log=lambda _m: None) == 1
    assert "à 75 ou plus" in outbox[0]["subject"]  # le seuil réglé dans l'app
    admin.execute("select alerts_sent from public.scrape_run where id = %s", (run_id,))
    assert admin.fetchone()[0] == 1
