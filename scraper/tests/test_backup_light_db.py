"""Sauvegarde légère (`scripts/backup/dump.sh`, BACKUP_MODE=light) : le catalogue ne garde que
les offres dont une autre table dépend ou qu'un compte a ajoutées, avec leurs lectures ; tout le
reste est entier, et la restauration d'essai (`verify.sh`) recharge le tout, clés étrangères
comprises. Le mode complet garde tout le catalogue, comme avant.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_backup_light_db.py -q

Les lignes posées ici sont validées (le dump lit une autre session), puis effacées.
"""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

from tests.pgtenancy import add_offer, as_admin, make_user, note

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

ROOT = Path(__file__).resolve().parents[2]
BACKUP = ROOT / "scripts" / "backup"


@pytest.fixture
def seeded():
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL, autocommit=True)
    cur = conn.cursor()
    as_admin(cur)
    user = make_user(cur, "backup-light@example.org")
    applied = add_offer(cur, "Applied Intern", "Acme", url="https://example.org/backup-applied")
    hand = add_offer(
        cur, "Added By Hand", "Beta", url="https://example.org/backup-hand", added_by=user
    )
    loose = add_offer(cur, "Never Touched", "Gamma", url="https://example.org/backup-loose")
    for offer in (applied, hand, loose):
        note(cur, user, offer, 70)
    cur.execute(
        "insert into public.application (opportunity_id, user_id, status) "
        "values (%s, %s, 'applied')",
        (applied, user),
    )
    yield {"user": user, "applied": applied, "hand": hand, "loose": loose}
    cur.execute(
        "delete from public.opportunity where id = any(%s::uuid[])", ([applied, hand, loose],)
    )
    cur.execute("delete from auth.users where id = %s", (user,))
    conn.close()


def dump(tmp_path: Path, mode: str) -> Path:
    out = tmp_path / mode
    env = {**os.environ, "SUPABASE_DB_URL": DB_URL, "BACKUP_MODE": mode, "LC_ALL": "C"}
    done = subprocess.run(
        ["bash", str(BACKUP / "dump.sh"), str(out)],
        env=env,
        capture_output=True,
        text=True,
        timeout=300,
    )
    assert done.returncode == 0, done.stderr
    return out


def manifest(out: Path) -> dict[str, int]:
    rows = (line.split("\t") for line in (out / "manifest.tsv").read_text().splitlines() if line)
    return {table: int(n) for table, n in rows}


def copied_ids(out: Path, table: str, column: int) -> set[str]:
    lines = (out / f"catalogue-{table}.copy").read_text().splitlines()
    return {line.split("\t")[column] for line in lines}


def verify(out: Path) -> subprocess.CompletedProcess:
    env = {**os.environ, "VERIFY_DB_URL": DB_URL, "LC_ALL": "C"}
    return subprocess.run(
        ["bash", str(BACKUP / "verify.sh"), str(out)],
        env=env,
        capture_output=True,
        text=True,
        timeout=300,
    )


def test_light_keeps_only_offers_something_depends_on(seeded, tmp_path: Path) -> None:
    out = dump(tmp_path, "light")
    kept = copied_ids(out, "opportunity", 0)
    assert seeded["applied"] in kept and seeded["hand"] in kept
    assert seeded["loose"] not in kept
    # Les lectures suivent leurs offres (opportunity_user : user_id, opportunity_id, …).
    readings = copied_ids(out, "opportunity_user", 1)
    assert (
        readings == kept & readings
        and seeded["applied"] in readings
        and seeded["loose"] not in readings
    )
    counts = manifest(out)
    assert counts["public.opportunity"] == len(kept)
    assert counts["public.application"] >= 1
    assert "mode=light" in (out / "meta.txt").read_text()


def test_light_backup_restores_with_its_foreign_keys(seeded, tmp_path: Path) -> None:
    done = verify(dump(tmp_path, "light"))
    assert done.returncode == 0, done.stdout + done.stderr
    assert "restauration vérifiée" in done.stdout


def test_full_backup_keeps_the_whole_catalogue(seeded, tmp_path: Path) -> None:
    out = dump(tmp_path, "full")
    assert not (out / "catalogue-opportunity.copy").exists()
    done = verify(out)
    assert done.returncode == 0, done.stdout + done.stderr
    psycopg = pytest.importorskip("psycopg")
    with psycopg.connect(DB_URL) as conn:
        total = conn.execute("select count(*) from public.opportunity").fetchone()[0]
    assert manifest(out)["public.opportunity"] == total


def test_an_unknown_mode_is_refused(tmp_path: Path) -> None:
    env = {**os.environ, "SUPABASE_DB_URL": DB_URL, "BACKUP_MODE": "partial"}
    done = subprocess.run(
        ["bash", str(BACKUP / "dump.sh"), str(tmp_path)], env=env, capture_output=True, text=True
    )
    assert done.returncode == 2 and "full ou light" in done.stderr


def restore(full: Path, light: Path, check) -> None:
    """Reprise réelle dans une base neuve « migrée et sans compte » ; `check(conn)` y regarde."""
    psycopg = pytest.importorskip("psycopg")
    target = DB_URL.rsplit("/", 1)[0] + "/kairo_restore_target"
    admin = psycopg.connect(DB_URL, autocommit=True)
    admin.execute("drop database if exists kairo_restore_target")
    admin.execute("create database kairo_restore_target")
    try:
        # Une cible « migrée et sans compte » : la structure de la complète, rien d'autre.
        env = {**os.environ, "LC_ALL": "C"}
        subprocess.run(
            ["psql", target, "-Xq", "-f", str(BACKUP / "prelude.sql")],
            env=env,
            check=True,
            capture_output=True,
        )
        for name in ("kairo-auth.dump", "kairo-data.dump"):
            if name == "kairo-data.dump":
                subprocess.run(
                    ["psql", target, "-Xqc", "drop schema public cascade"],
                    env=env,
                    check=True,
                    capture_output=True,
                )
            subprocess.run(
                ["pg_restore", "--dbname", target, "--no-owner", "--schema-only", str(full / name)],
                env=env,
                capture_output=True,
            )
        done = subprocess.run(
            [
                "bash",
                str(BACKUP / "restore.sh"),
                str(light),
                "--confirm",
                "127.0.0.1",
                "--catalogue",
                str(full),
            ],
            env={**env, "RESTORE_DB_URL": target},
            capture_output=True,
            text=True,
            timeout=300,
        )
        assert done.returncode == 0, done.stdout + done.stderr
        with psycopg.connect(target) as conn:
            check(conn)
    finally:
        admin.execute("drop database if exists kairo_restore_target with (force)")
        admin.close()


def test_restore_puts_the_light_backup_over_the_last_full_catalogue(seeded, tmp_path: Path) -> None:
    """Reprise réelle : la complète redonne tout le catalogue, la légère ses offres et le reste."""
    full, light = dump(tmp_path, "full"), dump(tmp_path, "light")

    def check(conn) -> None:
        restored = conn.execute("select count(*) from public.opportunity").fetchone()[0]
        loose = conn.execute(
            "select 1 from public.opportunity where id = %s", (seeded["loose"],)
        ).fetchone()
        applied = conn.execute(
            "select 1 from public.application where opportunity_id = %s", (seeded["applied"],)
        ).fetchone()
        assert restored == manifest(full)["public.opportunity"]
        assert loose is not None and applied is not None

    restore(full, light, check)


def test_restore_never_brings_back_an_account_deleted_since_the_full(seeded, tmp_path) -> None:
    """Un compte supprimé entre la complète (≤ 30 j) et la légère : ni son offre privée ni ses
    lectures ne reviennent, et aucune ligne ne vise une offre ou un compte absents."""
    psycopg = pytest.importorskip("psycopg")
    with psycopg.connect(DB_URL, autocommit=True) as conn:
        cur = conn.cursor()
        as_admin(cur)
        gone = make_user(cur, "backup-gone@example.org")
        mine = add_offer(
            cur, "Gone Private", "Delta", url="https://example.org/backup-gone", added_by=gone
        )
        note(cur, gone, seeded["loose"], 60)
        full = dump(tmp_path, "full")
        cur.execute("delete from public.opportunity where id = %s", (mine,))
        cur.execute("delete from auth.users where id = %s", (gone,))
    light = dump(tmp_path, "light")

    def check(conn) -> None:
        assert (
            conn.execute("select 1 from public.opportunity where id = %s", (mine,)).fetchone()
            is None
        )
        orphans = conn.execute(
            "select count(*) from public.opportunity_user u "
            "where not exists (select 1 from public.opportunity o where o.id = u.opportunity_id) "
            "or not exists (select 1 from auth.users a where a.id = u.user_id)"
        ).fetchone()[0]
        dangling = conn.execute(
            "select count(*) from public.opportunity o where o.duplicate_of is not null "
            "and not exists (select 1 from public.opportunity d where d.id = o.duplicate_of)"
        ).fetchone()[0]
        assert orphans == 0 and dangling == 0

    restore(full, light, check)


def test_the_night_is_full_once_then_incremental(tmp_path: Path) -> None:
    """Bucket vide : complète ; la nuit suivante trouve une complète récente et son état :
    incrémentale (la légère, quand la chaîne recommence : test_backup_incr_db.py)."""
    if not all(shutil.which(tool) for tool in ("rclone", "age", "age-keygen", "initdb")):
        pytest.skip("rclone, age ou initdb absent")
    key = tmp_path / "key.txt"
    subprocess.run(["age-keygen", "-o", str(key)], check=True, capture_output=True)
    recipient = next(
        line.split(": ")[1] for line in key.read_text().splitlines() if "public key" in line
    )
    bucket = tmp_path / "bucket"
    env = {
        **os.environ,
        "LC_ALL": "C",
        "SUPABASE_DB_URL": DB_URL,
        "BACKUP_AGE_RECIPIENT": recipient,
        "RCLONE_CONFIG_BACKUPS_TYPE": "local",
        "BACKUP_S3_BUCKET": str(bucket),
        "BACKUP_SCRATCH_PORT": "54398",
    }
    env.pop("RESEND_API_KEY", None)
    for expected in ("backup", "incr"):
        done = subprocess.run(
            ["bash", str(BACKUP / "nightly.sh")],
            env=env,
            capture_output=True,
            text=True,
            timeout=600,
        )
        assert done.returncode == 0, done.stdout + done.stderr
        assert any(p.name.startswith(f"kairo-{expected}-") for p in (bucket / "kairo").iterdir()), (
            done.stdout
        )
