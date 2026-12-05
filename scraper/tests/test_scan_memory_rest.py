"""Mémoire du scan (scan_memory.py, migration 235), de bout en bout à travers un VRAI PostgREST :
une offre que le scan rapporte à l'identique et que personne n'a touchée n'est plus relue ; toute
écriture d'un autre (faits, lecture du compte, lecture effacée, offre effacée) la fait relire,
et la décision est celle qu'aurait prise l'ingestion sans mémoire. Octets lus mesurés.

    cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up   # affiche les variables
    KAIRO_TEST_REST_URL=http://127.0.0.1:54380 \\
    KAIRO_TEST_REST_DB_URL=postgresql://postgres@127.0.0.1:54329/kairo_rest \\
      uv run pytest tests/test_scan_memory_rest.py -q
"""

from __future__ import annotations

import os
import shutil
from pathlib import Path
from unittest import mock

import pytest

from tests.test_tenancy_rest import DB_URL, OWNER_ID, REST_URL, jwt, offer, reading

pytestmark = pytest.mark.skipif(
    not (REST_URL and DB_URL), reason="KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL non définis"
)


@pytest.fixture
def admin():
    psycopg = pytest.importorskip("psycopg")
    assert "127.0.0.1" in REST_URL or "localhost" in REST_URL, "passerelle locale seulement"
    conn = psycopg.connect(DB_URL, autocommit=True)
    cur = conn.cursor()
    cur.execute("select to_regclass('kairo_test.applied') is not null")
    assert cur.fetchone()[0], "base non créée par tests/pg/rest.sh : refus"
    cur.execute("truncate public.opportunity cascade")
    yield cur
    cur.execute("truncate public.opportunity cascade")
    conn.close()


@pytest.fixture
def ben(admin, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("KAIRO_SCAN_MEMORY", raising=False)
    monkeypatch.delenv("RAILWAY_SERVICE_NAME", raising=False)
    monkeypatch.delenv("KAIRO_MEMORY_S3_BUCKET", raising=False)
    monkeypatch.setenv("KAIRO_SCAN_MEMORY_DIR", str(tmp_path / "memory"))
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

        client = db.get_client()
        received = {"bytes": 0}

        def count(response) -> None:
            response.read()
            received["bytes"] += len(response.content)

        client.postgrest.session.event_hooks["response"].append(count)
        client.kairo_received = received  # type: ignore[attr-defined]
        yield client


def ingest(client, rows):
    import db

    before = client.kairo_received["bytes"]
    report = db.upsert_opportunities(client, rows, reserved=set())
    return report, client.kairo_received["bytes"] - before


def batch(n: int = 30) -> list[dict]:
    return [offer(f"Intern {i:02d}", score=50 + i, score_reason=f"raison {i}") for i in range(n)]


def test_an_untouched_offer_is_not_read_again_and_the_decision_is_the_same(ben, admin) -> None:
    rows = batch()
    report, _ = ingest(ben, rows)
    assert (report.inserted, report.remembered) == (30, 0)
    report, read_full = ingest(ben, rows)  # relues, trouvées inchangées : retenues
    assert (report.unchanged, report.remembered, report.errors) == (30, 0, [])
    report, read_memory = ingest(ben, rows)
    assert (report.inserted, report.updated, report.unchanged, report.remembered) == (0, 0, 30, 30)
    print(f"octets lus : {read_full} relues, {read_memory} avec la mémoire")
    assert read_memory * 10 < read_full, (read_memory, read_full)


def test_any_write_by_someone_else_makes_the_offer_read_again(ben, admin) -> None:
    rows = batch(6)
    ingest(ben, rows)
    ingest(ben, rows)
    # Les faits (titre retouché), la lecture du compte (note), une lecture effacée, une offre
    # effacée : chaque fois la ligne est relue, et l'ingestion fait ce qu'elle faisait.
    admin.execute("update public.opportunity set title = 'Retouché' where title = 'Intern 00'")
    admin.execute(
        "update public.opportunity_user set score = 1 where user_id = %s and opportunity_id = "
        "(select id from public.opportunity where title = 'Intern 01')",
        (OWNER_ID,),
    )
    admin.execute(
        "delete from public.opportunity_user where user_id = %s and opportunity_id = "
        "(select id from public.opportunity where title = 'Intern 02')",
        (OWNER_ID,),
    )
    admin.execute("delete from public.opportunity where title = 'Intern 03'")
    report, _ = ingest(ben, rows)
    assert (report.inserted, report.updated, report.unchanged, report.remembered) == (1, 3, 2, 2)
    admin.execute("select count(*) from public.opportunity where title = 'Retouché'")
    assert admin.fetchone()[0] == 0
    assert reading(admin, OWNER_ID, "Intern 01") == (51, "raison 1", "keep")
    assert reading(admin, OWNER_ID, "Intern 02") == (52, "raison 2", "keep")
    # Ce que le scan apporte a changé (nouvelle note) : relue, réécrite. Seule Intern 05 est
    # sautée : 00-03 viennent d'être écrites (leur écriture les fait relire une fois).
    rows[4] = {**rows[4], "score": 99, "score_reason": "nouvelle"}
    report, _ = ingest(ben, rows)
    assert (report.updated, report.unchanged, report.remembered) == (1, 5, 1)
    report, _ = ingest(ben, rows)  # Intern 04 relue une fois (écrite), trouvée inchangée
    assert (report.updated, report.unchanged, report.remembered) == (0, 6, 5)
    assert reading(admin, OWNER_ID, "Intern 04") == (99, "nouvelle", "keep")


def test_lost_memory_or_missing_migration_reads_everything(ben, admin, tmp_path: Path) -> None:
    rows = batch(5)
    ingest(ben, rows)
    ingest(ben, rows)
    shutil.rmtree(tmp_path / "memory")
    report, _ = ingest(ben, rows)
    assert (report.unchanged, report.remembered) == (5, 0)  # relue, et la mémoire se refait
    report, _ = ingest(ben, rows)
    assert report.remembered == 5
    admin.execute("revoke execute on function public.kairo_xid_horizon() from service_role")
    try:
        admin.execute("notify pgrst, 'reload schema'")
        report, _ = ingest(ben, rows)
        assert (report.unchanged, report.remembered, report.errors) == (5, 0, [])
    finally:
        admin.execute("grant execute on function public.kairo_xid_horizon() to service_role")


def test_on_railway_it_lives_in_its_own_bucket_or_not_at_all(
    ben, admin, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import scan_memory

    monkeypatch.setenv("RAILWAY_SERVICE_NAME", "kairo-scan")
    assert scan_memory.Memory.open(ben) is None  # disque éphémère, pas de bucket
    if not shutil.which("rclone"):
        pytest.skip("rclone absent")
    bucket = tmp_path / "bucket"
    monkeypatch.setenv("KAIRO_MEMORY_S3_BUCKET", str(bucket))
    monkeypatch.setenv("RCLONE_CONFIG_MEMORY_TYPE", "local")
    rows = batch(4)
    ingest(ben, rows)
    ingest(ben, rows)
    stored = bucket / "scan-memory" / f"{OWNER_ID}.json.gz"
    assert stored.exists()
    shutil.rmtree(tmp_path / "memory")  # la passe suivante : un conteneur neuf
    report, _ = ingest(ben, rows)
    assert report.remembered == 4


def test_one_offer_reported_twice_with_two_contents_is_read_again(ben, admin) -> None:
    rows = batch(3)
    ingest(ben, rows)
    ingest(ben, rows)
    # La même annonce rendue deux fois par ce scan : d'abord changée, puis comme avant. Sans
    # mémoire, la première fait foi et s'écrit ; la mémoire ne doit pas la sauter.
    twice = [{**rows[0], "score": 99, "score_reason": "nouvelle"}, *rows]
    report, _ = ingest(ben, twice)
    assert (report.updated, report.unchanged, report.remembered) == (1, 3, 2)
    assert reading(admin, OWNER_ID, "Intern 00") == (99, "nouvelle", "keep")


def test_another_decision_code_or_another_base_starts_again(
    ben, admin, monkeypatch: pytest.MonkeyPatch
) -> None:
    import db

    rows = batch(3)
    ingest(ben, rows)
    ingest(ben, rows)
    assert ingest(ben, rows)[0].remembered == 3
    # Le code qui décide a changé (nouvelle version de l'ingestion) : tout est relu une fois.
    monkeypatch.setattr(db, "_decision_print", lambda: "une autre version")
    assert ingest(ben, rows)[0].remembered == 0
    assert ingest(ben, rows)[0].remembered == 3
    # Une autre base (reprise dans un nouveau projet) : de même.
    monkeypatch.setenv("SUPABASE_URL", "http://127.0.0.1:1/autre-projet")
    assert ingest(ben, rows)[0].remembered == 0


def test_an_empty_text_reading_that_disappears_is_read_again(ben, admin) -> None:
    # Une lecture qui ne porte que des textes vides : son effacement change la décision
    # (le vide revient en base), la mémoire ne doit pas le sauter.
    bare = offer(
        "Vide", score=None, score_reason="", score_version=None, rule_action=None, rule_flags=[]
    )
    ingest(ben, [bare])
    admin.execute(
        "insert into public.opportunity_user (user_id, opportunity_id, score_reason) "
        "select %s, id, '' from public.opportunity where title = 'Vide'",
        (OWNER_ID,),
    )
    report, _ = ingest(ben, [bare])
    assert (report.unchanged, report.remembered) == (1, 0)
    admin.execute("delete from public.opportunity_user where user_id = %s", (OWNER_ID,))
    report, _ = ingest(ben, [bare])
    assert report.remembered == 0 and report.updated == 1
