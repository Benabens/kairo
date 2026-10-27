"""Bout en bout — la notation d'un compte non propriétaire à travers un VRAI PostgREST.

Le vrai `account_score.run`, le vrai client de `db.get_client(acting_for=…)`, la vraie vue
`my_opportunity` et le vrai `personal.write` ; seul le modèle est simulé (aucun appel).
Prouve ce que les faux clients ne peuvent pas : Alice ne lit que ce qu'elle peut voir, n'écrit
que SA lecture, et rien de Ben ni du catalogue ne bouge. Mêmes variables et même base de
répétition que tests/test_tenancy_rest.py (voir son en-tête) ; sauté sans elles.
"""

from __future__ import annotations

import os
from datetime import date
from unittest import mock

import pytest

from tests.test_account_scoring import ScriptedClient
from tests.test_tenancy_rest import ALICE_EMAIL, ALICE_ID, DB_URL, OWNER_ID, REST_URL, jwt

pytestmark = pytest.mark.skipif(
    not (REST_URL and DB_URL), reason="KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL non définis"
)
BOB_ID = "b0b00000-0000-4000-8000-000000000b0b"
TITLES = [f"Data Intern {i}" for i in range(1, 6)]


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
        cur.execute("delete from public.profile where user_id in (%s, %s)", (ALICE_ID, BOB_ID))
        cur.execute("delete from auth.users where id in (%s, %s)", (ALICE_ID, BOB_ID))

    clean()
    cur.execute("update public.kairo_config set signup_open = true")
    cur.execute(
        "insert into auth.users (id, email) values (%s, %s), (%s, %s)",
        (ALICE_ID, ALICE_EMAIL, BOB_ID, "bob-rest@example.com"),
    )
    cur.execute("update public.kairo_config set signup_open = false")
    for uid, onboarded in ((ALICE_ID, "now()"), (BOB_ID, "null")):
        cur.execute(
            "insert into public.profile (user_id, headline, keywords, exclude_keywords, "
            "locations, study_level, onboarded_at) "
            f"values (%s, %s, %s, %s, %s, 'msc', {onboarded})",
            (uid, "Stage en data science", ["data"], ["sales"], ["paris"]),
        )
    rows = [(t, False) for t in TITLES] + [("Sales Intern", False), ("Data Intern réservé", True)]
    for n, (title, owner_only) in enumerate(rows):
        cur.execute(
            "insert into public.opportunity (space, kind, title, company, location, url, "
            "dedupe_hash, description, owner_only, source) values ('internship', 'internship', %s, "
            "'Acme', 'Paris', %s, %s, 'Une description.', %s, 'custom:rest-test')",
            (title, f"https://jobs.example/acct-{n}", f"acct-rest-{n}", owner_only),
        )
    # Ben a déjà SA lecture de deux offres, avec son propre barème.
    cur.execute(
        "insert into public.opportunity_user (user_id, opportunity_id, score, score_reason, "
        "score_version) select %s, id, 91, 'note de Ben', 'ben-v1' from public.opportunity "
        "where title in ('Data Intern 1', 'Data Intern réservé')",
        (OWNER_ID,),
    )
    yield cur
    clean()
    conn.close()


@pytest.fixture(scope="module")
def acting():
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

        yield lambda user_id: db.get_client(acting_for=user_id)


def readings(admin, user_id: str) -> dict[str, tuple]:
    admin.execute(
        "select o.title, ou.score, ou.score_reason, ou.score_version, ou.rule_action "
        "from public.opportunity_user ou join public.opportunity o on o.id = ou.opportunity_id "
        "where ou.user_id = %s",
        (user_id,),
    )
    return {r[0]: r[1:] for r in admin.fetchall()}


def score(client, user_id: str, limit: int):
    import account_score
    import personal

    llm_client = ScriptedClient()
    report = account_score.run(
        client,
        llm_client,
        user_id,
        limit,
        lambda uid, rows: personal.write(client, rows, user_id=uid),
        today=date.today(),
        log=lambda _m: None,
    )
    return report, llm_client


def test_alice_gets_her_own_reading_of_what_she_may_see_and_nothing_else_moves(admin, acting):
    ben_before = readings(admin, OWNER_ID)
    admin.execute("select title, kind, space from public.opportunity order by title")
    catalogue_before = admin.fetchall()

    report, llm_client = score(acting(ALICE_ID), ALICE_ID, 3)

    # 5 offres lisibles : ni « Sales » (écartée par SES règles), ni l'offre réservée à Ben.
    assert (report.candidates, report.dropped_by_rules, report.scored) == (5, 1, 3)
    sent = "\n".join(user for _system, user in llm_client.prompts)
    assert "réservé" not in sent and "Sales" not in sent
    assert "Stage en data science" in llm_client.prompts[0][0]
    hers = readings(admin, ALICE_ID)
    assert len(hers) == 3 and set(hers) <= set(TITLES)
    assert all(
        v[2].startswith("account-v1-llm-") and v[3] in ("keep", "suspect") for v in hers.values()
    )
    # Le simulateur répond kind = job : le catalogue ne doit pas avoir été « corrigé ».
    assert readings(admin, OWNER_ID) == ben_before
    admin.execute("select title, kind, space from public.opportunity order by title")
    assert admin.fetchall() == catalogue_before
    assert readings(admin, BOB_ID) == {}


def test_a_second_pass_only_pays_for_what_is_left(admin, acting):
    first = readings(admin, ALICE_ID)
    report, llm_client = score(acting(ALICE_ID), ALICE_ID, 10)
    assert (report.candidates, report.scored, llm_client.stats.calls) == (2, 2, 1)
    after = readings(admin, ALICE_ID)
    assert set(after) == set(TITLES)
    assert all(after[t] == first[t] for t in first)  # rien de déjà noté n'est réécrit


def test_an_account_that_has_not_finished_onboarding_reads_nothing(admin, acting):
    from scoring import account

    with pytest.raises(account.ProfileIncomplete):
        score(acting(BOB_ID), BOB_ID, 10)
    assert readings(admin, BOB_ID) == {}


def test_a_note_from_a_previous_model_is_not_counted_stale_through_postgrest(admin, acting):
    """Le filtre `not.in.(…)` du rattrapage, tel que PostgREST le lit vraiment : une note dont
    la version reste valable (modèle précédent) n'est ni comptée ni relue."""
    import rescore

    ben = acting(OWNER_ID)
    current = dict.fromkeys(("internship", "job", "program"), "modele-courant-v1")
    assert rescore.count_stale(ben, current) == 2  # les deux notes « ben-v1 » de la fixture
    kept = {"internship": {"ben-v1"}, "job": set(), "program": set()}
    assert rescore.count_stale(ben, current, also_valid=kept) == 0
    assert rescore.count_stale(ben, current, space="internship", also_valid=kept) == 0
    _unscored, stale = rescore.fetch_candidates(ben, current, 50, 50, False, also_valid=kept)
    assert stale == []


def test_le_rattrapage_du_proprietaire_ne_note_pas_une_demande_a_un_labo(admin, acting):
    """Décision de Ben (27/10) : une demande à un labo n'est pas notée par l'IA, même pour le
    propriétaire (rattrapage `rescore.py`)."""
    import rescore

    cur = admin
    cur.execute(
        "insert into public.opportunity (space, kind, title, company, location, url, dedupe_hash, "
        "source, added_by) values ('program', 'lab_request', 'Stage de recherche — labo', 'EPFL', "
        "'', 'https://lab.example.org/', 'manual:labo-test', 'custom:lab', %s) returning id",
        (OWNER_ID,),
    )
    lab_id = cur.fetchone()[0]
    try:
        current = dict.fromkeys(("internship", "job", "program"), "modele-courant-v1")
        unscored, stale = rescore.fetch_candidates(acting(OWNER_ID), current, 50, 50, False)
        assert str(lab_id) not in {str(r["id"]) for r in unscored + stale}
    finally:
        cur.execute("delete from public.opportunity where id = %s", (lab_id,))
