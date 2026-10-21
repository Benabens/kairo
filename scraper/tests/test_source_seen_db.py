"""Tests SQL de la mémoire des annonces lues et écartées (migration 171).

Une page carrière qui ne donne pas le titre dans sa liste (sitemap de Meta : 1 238 adresses
numériques) oblige à lire chaque annonce pour savoir si elle est étudiante. Sans mémoire, une
annonce lue puis écartée est relue au passage suivant (docs/SOURCES.md § 11) : 1 200 pages par
jour chez Meta. La table retient les adresses lues et écartées, par source.

Rien n'en sort vers un compte : ni un visiteur ni une session n'y lisent ni n'y écrivent ; seul
le scraper (service_role) s'en sert. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import os

import pytest

from tests.pgtenancy import as_admin, as_anon, as_service, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

URL = "https://www.metacareers.com/profile/job_details/998357492128826/"


@pytest.fixture
def db():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL)
    conn.autocommit = False
    yield conn
    conn.rollback()
    conn.close()


def test_le_scraper_retient_une_adresse_lue_une_fois(db) -> None:
    cur = db.cursor()
    as_service(cur)
    for _ in range(2):  # une seconde passe ne double rien
        cur.execute(
            "insert into public.source_seen (source, url) values (%s, %s) "
            "on conflict (source, url) do update set seen_at = now()",
            ("ats:meta:www.metacareers.com", URL),
        )
    cur.execute("select count(*) from public.source_seen where url = %s", (URL,))
    assert cur.fetchone() == (1,)


def test_aucun_compte_ni_visiteur_n_y_a_acces(db) -> None:
    import psycopg

    cur = db.cursor()
    as_admin(cur)
    alice = make_user(cur, "alice@example.org")
    for become in (lambda c: as_anon(c), lambda c: as_user(c, alice)):
        with pytest.raises(psycopg.Error, match="permission denied"), db.transaction():
            inner = db.cursor()
            become(inner)
            inner.execute("select 1 from public.source_seen limit 1")
