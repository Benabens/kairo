"""Bout en bout — l'alerte e-mail à travers un VRAI PostgREST, deux comptes.

Le vrai `alerts.send_alerts` / `alerts.run`, les vrais clients de `db.get_client`, la vraie
vue `my_opportunity`. Prouve ce que les règles pures ne peuvent pas : les filtres tels que
PostgREST les lit (offres récentes, note corrigée, copie cachée, offre écartée, ajout à la
main), ce que chaque compte reçoit, à quelle adresse, seulement s'il l'a demandé, et qu'une
offre ne part qu'une fois.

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
BULK = 21


def ago(hours: float) -> str:
    return (NOW - timedelta(hours=hours)).isoformat()


# titre → (vue il y a … heures, note du propriétaire, barème de sa lecture, note d'Alice)
OFFERS: dict[str, tuple[float, int | None, str | None, int | None]] = {
    "Recent Intern": (10, 91, RANKED, 60),
    # L'avant-veille : 48 h plus la durée d'un scan. Elle part encore (marge du scan).
    "Edge Intern": (48.4, 90, RANKED, None),
    "Old Intern": (120, 95, RANKED, 97),
    "Raw Intern": (5, 88, None, None),
    "Kept Intern": (3, 85, RANKED, None),
    "Copy Intern": (4, 86, RANKED, None),
    "Seen Again Intern": (2, 84, RANKED, None),
    "Seen Before Intern": (72, 83, RANKED, None),
    # Connue depuis trois semaines sous une reprise, elle arrive par une page carrière :
    "Rejoined Intern": (2, 89, RANKED, None),
    "Known Intern": (500, 89, RANKED, None),
    "Dropped Intern": (6, 90, RANKED, None),
    "Ignored Intern": (6, 87, RANKED, 88),  # le propriétaire l'a triée hier soir, pas Alice
    "Own Intern": (6, 93, RANKED, None),
    "Demoted Intern": (6, 40, RANKED, 30),  # note d'intérêt 92, corrigée à 40
    **{f"Bulk Intern {n:02d}": (8, 76, RANKED, None) for n in range(BULK)},
}
COPIES = (
    ("Copy Intern", "Kept Intern"),
    ("Seen Before Intern", "Seen Again Intern"),
    ("Known Intern", "Rejoined Intern"),
)
ANNOUNCED = 3 + BULK  # Recent, Edge, Kept, et les Bulk


@pytest.fixture(scope="module")
def admin():
    psycopg = pytest.importorskip("psycopg")
    assert "127.0.0.1" in REST_URL or "localhost" in REST_URL, "passerelle locale seulement"
    conn = psycopg.connect(DB_URL, autocommit=True)
    cur = conn.cursor()
    cur.execute("select to_regclass('kairo_test.applied') is not null")
    assert cur.fetchone()[0], "base non créée par tests/pg/rest.sh : refus"
    cur.execute(
        "select count(*) from information_schema.columns where table_schema = 'public' "
        "and table_name = 'profile' and column_name = 'alert_email'"
    )
    if not cur.fetchone()[0]:
        pytest.skip("migration 101 non appliquée à cette base")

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
    # Alice est abonnée : l'e-mail du jour ne part plus qu'aux abonnés (et au propriétaire).
    cur.execute(
        "insert into public.subscription (user_id, plan, status) values (%s, 'pro', 'active')",
        (ALICE_ID,),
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
                        92 if title == "Demoted Intern" else note,
                        version,
                        "drop" if title == "Dropped Intern" else "keep",
                    ),
                )
    # La même annonce sous deux sources : la copie pointe vers la ligne gardée (091).
    for copy, kept in COPIES:
        cur.execute(
            "update public.opportunity set duplicate_of = %s where id = %s", (ids[kept], ids[copy])
        )
    # Une offre déjà triée par le propriétaire : elle a quitté SON Inbox.
    cur.execute(
        "insert into public.application (opportunity_id, user_id, status) "
        "values (%s, %s, 'ignored')",
        (ids["Ignored Intern"], OWNER_ID),
    )
    # … et l'une d'elles est déjà partie en alerte, sous sa première source.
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

        yield {
            "ben": db.get_client(),
            "alice": db.get_client(acting_for=ALICE_ID),
            "for": lambda user_id: db.get_client(acting_for=user_id),
        }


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
        "KAIRO_ALERT_MAX_MAILS": "",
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


def forget(admin, user_id: str, title: str) -> None:
    admin.execute(
        "update public.opportunity_user set alerted_at = null where user_id = %s and "
        "opportunity_id = (select id from public.opportunity where title = %s)",
        (user_id, title),
    )


def subscribe(admin, user_id: str, wanted: bool) -> None:
    admin.execute(
        "update public.profile set alert_email = %s where user_id = %s", (wanted, user_id)
    )


def test_without_a_mail_key_nothing_is_sent_and_nothing_is_marked(admin, clients):
    import alerts

    with mock.patch.dict(os.environ, {"RESEND_API_KEY": ""}):
        assert alerts.send_alerts(clients["ben"], 75, now=NOW) == (0, [])
    assert alerted(admin, OWNER_ID) == {"Seen Before Intern"}


def test_an_alert_carries_only_recent_offers_one_per_posting_and_counts_the_rest(
    admin, clients, outbox
):
    import alerts

    assert alerts.send_alerts(clients["ben"], 75, now=NOW) == (ANNOUNCED, [])
    (mail,) = outbox
    text = mail["text"]
    assert mail["to"] == [OWNER_TO]
    assert mail["subject"] == f"Kairo : {ANNOUNCED} nouvelles offres à 75 ou plus"
    assert "Recent Intern" in text and "Kept Intern" in text and "Edge Intern" in text
    # 5 lignes (91, 90, 85, puis deux à 76), le reste compté ; chaque ligne ouvre la fiche.
    assert text.count("Bulk Intern") == 2 and f"Et {ANNOUNCED - 5} autres dans ton Inbox." in text
    assert mail["html"].count('href="https://app.x/offres/') == 5
    for silent in (
        "Old Intern",  # vue il y a cinq jours : un arriéré ne part pas
        "Raw Intern",  # note pas encore corrigée par la faisabilité
        "Demoted Intern",  # intérêt 92, note corrigée 40 : c'est la note corrigée qui compte
        "Copy Intern",  # cachée derrière « Kept Intern »
        "Seen Again Intern",  # déjà annoncée sous sa première source
        "Rejoined Intern",  # connue depuis trois semaines sous une autre source
        "Dropped Intern",  # écartée par ses règles
        "Ignored Intern",  # déjà triée : elle n'est plus dans son Inbox
        "Own Intern",  # il l'a ajoutée lui-même
    ):
        assert silent not in text, silent
    # Tout ce qui est annoncé ou compté est marqué, et les annonces déjà connues aussi :
    # rien ne revient demain. Ce qui attend (note brute) ou sort du champ reste intact.
    assert alerted(admin, OWNER_ID) == {
        "Recent Intern",
        "Edge Intern",
        "Kept Intern",
        "Seen Again Intern",
        "Seen Before Intern",
        "Rejoined Intern",
        "Ignored Intern",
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
    (mail,) = outbox
    assert "Raw Intern" in mail["text"]
    assert mail["subject"].startswith("Kairo : 1 nouvelle offre")


def test_a_new_account_gets_its_recent_offers_at_its_own_address_never_its_backlog(
    admin, clients, outbox
):
    import alerts

    assert alerts.send_alerts(clients["alice"], 50, now=NOW) == (2, [])
    (mail,) = outbox
    assert mail["to"] == [ALICE_EMAIL]  # KAIRO_ALERT_TO ne détourne que le courrier du propriétaire
    assert "Recent Intern" in mail["text"] and "Old Intern" not in mail["text"]
    assert "Ignored Intern" in mail["text"]  # triée par un autre compte, pas par elle
    assert alerted(admin, ALICE_ID) == {"Recent Intern", "Ignored Intern"}
    assert "Recent Intern" in alerted(admin, OWNER_ID)  # chacun sa lecture


def test_the_scan_writes_only_to_the_accounts_that_asked_each_with_its_own_threshold(
    admin, clients, outbox
):
    import alerts

    admin.execute(
        "insert into public.scrape_run (started_at, finished_at, trigger, new_count, "
        "scored_count, alerts_sent, errors) values (now() - interval '5 minutes', now(), "
        "'cron', 3, 3, 0, '[]') returning id"
    )
    run_id = admin.fetchone()[0]
    for user_id in (OWNER_ID, ALICE_ID):
        forget(admin, user_id, "Recent Intern")
    said: list[str] = []
    quiet = {"client_for": clients["for"], "now": NOW, "log": said.append}

    # Personne n'a demandé l'e-mail : rien ne part, pour personne.
    subscribe(admin, OWNER_ID, False)
    assert alerts.run(clients["ben"], **quiet) == 0
    assert outbox == []

    # Le propriétaire seul l'a demandé : son seuil (75), son adresse, son journal.
    subscribe(admin, OWNER_ID, True)
    assert alerts.run(clients["ben"], **quiet) == 1
    (mail,) = outbox
    assert mail["to"] == [OWNER_TO] and "à 75 ou plus" in mail["subject"]
    admin.execute("select alerts_sent from public.scrape_run where id = %s", (run_id,))
    assert admin.fetchone()[0] == 1
    assert "Recent Intern" not in alerted(admin, ALICE_ID)

    # Alice le demande à son tour, sans abonnement : plus de plan gratuit, rien ne part.
    admin.execute("delete from public.subscription where user_id = %s", (ALICE_ID,))
    subscribe(admin, ALICE_ID, True)
    assert alerts.run(clients["ben"], **quiet) == 0
    assert len(outbox) == 1
    # Abonnée : son seuil à elle (50), son adresse.
    admin.execute(
        "insert into public.subscription (user_id, plan, status) values (%s, 'pro', 'active') "
        "on conflict (user_id) do update set plan = 'pro', status = 'active'",
        (ALICE_ID,),
    )
    assert alerts.run(clients["ben"], **quiet) == 1
    assert outbox[1]["to"] == [ALICE_EMAIL] and "à 50 ou plus" in outbox[1]["subject"]
    # Le journal du scan : des nombres, jamais une adresse, un compte ou une offre.
    journal = "\n".join(said)
    for private in (ALICE_EMAIL, OWNER_TO, ALICE_ID, OWNER_ID, "Recent Intern", "raison"):
        assert private not in journal, private
    assert "1 e-mail(s) pour 2 compte(s)" in journal


def test_a_scan_never_sends_more_mails_than_its_cap_the_owner_first(admin, clients, outbox):
    import alerts

    for user_id in (OWNER_ID, ALICE_ID):
        forget(admin, user_id, "Recent Intern")
    said: list[str] = []
    with mock.patch.dict(os.environ, {"KAIRO_ALERT_MAX_MAILS": "1"}):
        assert alerts.run(clients["ben"], client_for=clients["for"], now=NOW, log=said.append) == 1
    assert [m["to"] for m in outbox] == [[OWNER_TO]]
    assert any("plafond" in line for line in said)
    assert "Recent Intern" not in alerted(admin, ALICE_ID)  # elle l'aura au scan suivant


def test_the_scan_journal_warns_when_the_day_nears_the_free_mail_quota(admin, clients, outbox):
    import alerts

    admin.execute("delete from public.scrape_run")
    admin.execute(
        "insert into public.scrape_run (started_at, finished_at, trigger, new_count, "
        "scored_count, alerts_sent, errors) values (now() - interval '5 minutes', now(), "
        "'cron', 3, 3, 0, '[]') returning id"
    )
    run_id = admin.fetchone()[0]
    admin.execute(
        "update auth.users set last_sign_in_at = %s where id in (%s, %s)",
        (NOW - timedelta(hours=2), OWNER_ID, ALICE_ID),
    )
    for user_id in (OWNER_ID, ALICE_ID):
        subscribe(admin, user_id, True)
        forget(admin, user_id, "Recent Intern")
    said: list[str] = []
    # Loin du quota : le journal ne dit rien des e-mails.
    alerts.run(clients["ben"], client_for=clients["for"], now=NOW, log=said.append)
    admin.execute("select errors from public.scrape_run where id = %s", (run_id,))
    assert admin.fetchone()[0] == []
    # Deux connexions depuis 24 h et deux alertes : au seuil (abaissé pour le test), il le dit.
    for user_id in (OWNER_ID, ALICE_ID):
        forget(admin, user_id, "Recent Intern")
    with mock.patch.object(alerts, "DAILY_WARN", 4):
        alerts.run(clients["ben"], client_for=clients["for"], now=NOW, log=said.append)
    admin.execute("select errors from public.scrape_run where id = %s", (run_id,))
    (warning,) = admin.fetchone()[0]
    assert "environ 4 sur 24 h, estimation (2 alerte(s) de ce scan, 2 compte(s)" in warning
    assert "100 par jour" in warning
    assert any("quota gratuit" in line for line in said)
    # Relancée, l'étape ne répète pas sa ligne ; et sans aucun abonné elle prévient encore :
    # les liens de connexion entament le même quota.
    for user_id in (OWNER_ID, ALICE_ID):
        subscribe(admin, user_id, False)
    with mock.patch.object(alerts, "DAILY_WARN", 2):
        alerts.run(clients["ben"], client_for=clients["for"], now=NOW, log=said.append)
    admin.execute("select errors from public.scrape_run where id = %s", (run_id,))
    (again,) = admin.fetchone()[0]
    assert "environ 2 sur 24 h, estimation (0 alerte(s) de ce scan, 2 compte(s)" in again
    subscribe(admin, OWNER_ID, True)
