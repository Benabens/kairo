"""Bout en bout — `head_text.py` à travers un VRAI PostgREST : la tête que lit chaque compte
(ses notes, sans copies ni offres écartées ou ajoutées à la main) et les employeurs que le
catalogue tient d'une page carrière.

Mêmes variables et même base de répétition que tests/test_tenancy_rest.py ; sauté sans elles.
"""

from __future__ import annotations

import os
from unittest import mock

import pytest

from tests.test_tenancy_rest import ALICE_EMAIL, ALICE_ID, DB_URL, OWNER_ID, REST_URL, jwt

pytestmark = pytest.mark.skipif(
    not (REST_URL and DB_URL), reason="KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL non définis"
)

TEXT = "Join the team. You will build services with Python and ship them to production."
# (titre, société, source, texte, note du propriétaire, note d'Alice)
OFFERS = [
    ("Stage A", "MBDA", "linkedin", None, 92, None),
    ("Stage B", "Mbda Inc.", "linkedin", "", 88, None),
    ("Stage C", "Nvidia", "linkedin", None, 87, None),
    ("Stage D", "NVIDIA", "ats:workday:nvidia", TEXT, 86, 70),
    ("Stage E", "Acme", "ats:greenhouse:acme", TEXT, 60, 95),
    ("Stage écarté", "Zeta", "linkedin", None, 99, None),
    ("Stage copie", "Zeta", "linkedin", None, 98, None),
    ("Stage sans note", "Zeta", "linkedin", None, None, None),
]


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
        cur.execute("delete from auth.users where id = %s", (ALICE_ID,))

    clean()
    cur.execute("update public.kairo_config set signup_open = true")
    cur.execute("insert into auth.users (id, email) values (%s, %s)", (ALICE_ID, ALICE_EMAIL))
    cur.execute("update public.kairo_config set signup_open = false")
    ids: dict[str, str] = {}
    for n, (title, company, source, text, ben, alice) in enumerate(OFFERS):
        cur.execute(
            "insert into public.opportunity (space, kind, title, company, location, url, "
            "dedupe_hash, description, source, owner_only) values ('internship', 'internship', "
            "%s, %s, 'Paris, France', %s, %s, %s, %s, %s) returning id",
            (
                title,
                company,
                f"https://jobs.example/ht-{n}",
                f"ht-rest-{n}",
                text,
                source,
                source == "linkedin",
            ),
        )
        ids[title] = cur.fetchone()[0]
        for uid, note in ((OWNER_ID, ben), (ALICE_ID, alice)):
            if note is not None:
                cur.execute(
                    "insert into public.opportunity_user (user_id, opportunity_id, score, "
                    "rule_action) values (%s, %s, %s, %s)",
                    (uid, ids[title], note, "drop" if title == "Stage écarté" else "keep"),
                )
    cur.execute(
        "update public.opportunity set duplicate_of = %s where id = %s",
        (ids["Stage A"], ids["Stage copie"]),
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


def test_the_head_is_the_account_own_ranking_and_says_where_the_text_is_missing(admin, clients):
    import head_text

    head = head_text.fetch_head(clients["ben"], "internship", 4)
    assert [r["title"] for r in head] == ["Stage A", "Stage B", "Stage C", "Stage D"]
    direct = head_text.fetch_direct(clients["ben"])
    assert direct == {"nvidia": 1, "acme": 1}
    lines = head_text.missing(head, direct)
    assert [(e.company, e.offers, e.best, e.direct) for e in lines] == [
        ("MBDA", 2, 92, 0),
        ("Nvidia", 1, 87, 1),
    ]


def test_another_account_reads_its_own_head(admin, clients):
    import head_text

    head = head_text.fetch_head(clients["alice"], "internship", 10)
    assert [r["title"] for r in head] == ["Stage E", "Stage D"]  # ses notes, son catalogue
    assert head_text.missing(head, head_text.fetch_direct(clients["alice"])) == []
