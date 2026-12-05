"""Sauvegarde incrémentale (`scripts/backup/incr.sh`, docs/BACKUP.md § Incrémentales) : une
chaîne « complète ou légère, puis incrémentales » se restaure à l'identique — chaque table ligne à
ligne, le catalogue sur son périmètre —, avec ses insertions, mises à jour, effacements, offres
devenues ou plus référencées, comptes créés et supprimés ; et la nuit (`nightly.sh`) enchaîne
complète → incrémentales → légère quand la chaîne est pleine, puis se restaure depuis le bucket.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_backup_incr_db.py -q

Les lignes posées ici sont validées (les scripts lisent une autre session), puis effacées.
"""

from __future__ import annotations

import gzip
import os
import shutil
import subprocess
import tarfile
import time
from pathlib import Path

import pytest

from tests.pgtenancy import add_offer, as_admin, make_user, note

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

ROOT = Path(__file__).resolve().parents[2]
BACKUP = ROOT / "scripts" / "backup"
TARGET = "kairo_incr_target"
ENV = {**os.environ, "LC_ALL": "C", "PGTZ": "UTC"}


def sh(script: str, *args: str, **env: str) -> subprocess.CompletedProcess:
    done = subprocess.run(
        ["bash", str(BACKUP / script), *args],
        env={**ENV, **env},
        capture_output=True,
        text=True,
        timeout=600,
    )
    assert done.returncode == 0, done.stdout + done.stderr
    return done


def meta(out: Path, key: str) -> str:
    for line in (out / "meta.txt").read_text().splitlines():
        if line.startswith(f"{key}="):
            return line.split("=", 1)[1]
    return ""


def base(tmp: Path, mode: str) -> tuple[Path, Path]:
    """Une complète ou une légère, restaurée à l'essai : (dossier, clés suivies)."""
    out, keys = tmp / mode, tmp / f"{mode}.keys"
    sh("dump.sh", str(out), SUPABASE_DB_URL=DB_URL, BACKUP_MODE=mode, BACKUP_NAME=mode)
    sh("verify.sh", str(out), VERIFY_DB_URL=DB_URL, VERIFY_KEYS_OUT=str(keys))
    assert meta(out, "boundary").isdigit()
    return out, keys


def chain_env(prev: Path, keys: Path, name: str) -> dict[str, str]:
    """Ce que nightly.sh passe à incr.sh depuis l'état de l'archive précédente."""
    schema = meta(prev, "schema") or Path(f"{keys}.schema").read_text().strip()
    return {
        "SUPABASE_DB_URL": DB_URL,
        "BACKUP_SINCE": meta(prev, "boundary"),
        "BACKUP_PREV_KEYS": str(keys),
        "BACKUP_PREV_SCHEMA": schema,
        "BACKUP_PREV_CLUSTER": meta(prev, "cluster"),
        "BACKUP_NAME": name,
        "BACKUP_PREV": meta(prev, "name"),
        "BACKUP_BASE": meta(prev, "base") or meta(prev, "name"),
    }


def incr(tmp: Path, prev: Path, keys: Path, name: str) -> tuple[Path, Path]:
    out, new = tmp / name, tmp / f"{name}.keys"
    sh("incr.sh", str(out), str(new), **chain_env(prev, keys, name))
    return out, new


def psql(url: str, sql: str) -> list[list[str]]:
    done = subprocess.run(
        ["psql", url, "-XAtq", "-F", "\t", "-v", "ON_ERROR_STOP=1"],
        input=sql,
        env=ENV,
        capture_output=True,
        text=True,
        check=True,
    )
    return [line.split("\t") for line in done.stdout.splitlines() if line]


def digests(url: str, tables: list[str], scoped: set[str]) -> dict[str, str]:
    """Empreinte du contenu de chaque table (le catalogue : ses lignes suivies seulement)."""
    lines = [f"\\i '{BACKUP / 'scope.sql'}'"]
    for t in tables:
        where = ""
        if t in scoped:
            col = "id" if t == "public.opportunity" else "opportunity_id"
            where = f" where x.{col} in (select id from _scope)"
        agg = "md5(coalesce(string_agg(x::text, E'\\n' order by x::text), ''))"
        lines.append(f"select '{t}', count(*), {agg} from {t} x{where};")
    lines.append(
        "select format('%I.%I', schemaname, sequencename), coalesce(last_value, 0) "
        "from pg_sequences where schemaname in ('public', 'reseau') order by 1;"
    )
    return {row[0]: "/".join(row[1:]) for row in psql(url, "\n".join(lines))}


def tracked(out: Path) -> list[str]:
    return [line.split("\t")[0] for line in (out / "manifest.tsv").read_text().splitlines()]


def restore(
    chain_base: Path, *incrs: Path, catalogue: Path | None = None, ok: bool = True
) -> subprocess.CompletedProcess:
    """Reprise réelle dans une base neuve « migrée et sans compte » (structure de la base de la
    chaîne), `kairo_incr_target` (effacée par `drop_target`)."""
    psql(DB_URL, f"drop database if exists {TARGET} with (force); create database {TARGET};")
    subprocess.run(
        ["psql", target_url(), "-Xq", "-f", str(BACKUP / "prelude.sql")],
        env=ENV,
        check=True,
        capture_output=True,
    )
    schema_from = catalogue or chain_base
    for name in ("kairo-auth.dump", "kairo-data.dump"):
        if name == "kairo-data.dump":
            psql(target_url(), "drop schema public cascade;")
        subprocess.run(
            [
                "pg_restore",
                "--dbname",
                target_url(),
                "--no-owner",
                "--schema-only",
                str(schema_from / name),
            ],
            env=ENV,
            capture_output=True,
        )
    args = [str(chain_base), "--confirm", "127.0.0.1"]
    if catalogue:
        args += ["--catalogue", str(catalogue)]
    if incrs:
        args += ["--incr", *map(str, incrs)]
    done = subprocess.run(
        ["bash", str(BACKUP / "restore.sh"), *args],
        env={**ENV, "RESTORE_DB_URL": target_url()},
        capture_output=True,
        text=True,
        timeout=600,
    )
    if ok:
        assert done.returncode == 0, done.stdout + done.stderr
        assert "restauration terminée" in done.stdout
    return done


def target_url() -> str:
    return DB_URL.rsplit("/", 1)[0] + f"/{TARGET}"


def drop_target() -> None:
    psql(DB_URL, f"drop database if exists {TARGET} with (force);")


@pytest.fixture
def world():
    """Un compte, des offres (une suivie, une qui ne le sera plus, une jamais suivie, une
    ajoutée à la main), des lectures ; tout est effacé à la fin."""
    psycopg = pytest.importorskip("psycopg")
    conn = psycopg.connect(DB_URL, autocommit=True)
    cur = conn.cursor()
    as_admin(cur)
    user = make_user(cur, "backup-incr@example.org")
    offers = {
        "applied": add_offer(cur, "Applied", "Acme", url="https://example.org/incr-applied"),
        "dropped": add_offer(cur, "Dropped", "Beta", url="https://example.org/incr-dropped"),
        "old": add_offer(cur, "Old Loose", "Gamma", url="https://example.org/incr-old"),
        "hand": add_offer(
            cur, "By Hand", "Delta", url="https://example.org/incr-hand", added_by=user
        ),
    }
    for offer in offers.values():
        note(cur, user, offer, 60)
    for key in ("applied", "dropped"):
        cur.execute(
            "insert into public.application (opportunity_id, user_id, status) "
            "values (%s, %s, 'applied')",
            (offers[key], user),
        )
    made = {"users": [user], "offers": list(offers.values())}
    yield cur, user, offers, made
    as_admin(cur)
    cur.execute(
        "delete from public.opportunity_merge_log where user_id = any(%s::uuid[])", (made["users"],)
    )
    cur.execute("delete from public.opportunity where id = any(%s::uuid[])", (made["offers"],))
    cur.execute("delete from auth.users where id = any(%s::uuid[])", (made["users"],))
    conn.close()
    drop_target()


def churn_once(cur, user, offers, made) -> None:
    """Après la base : un compte créé, une offre ancienne devenue suivie, une plus suivie (elle
    reste au catalogue), une offre retouchée, une offre privée effacée, des lectures."""
    other = make_user(cur, "backup-incr-2@example.org")
    made["users"].append(other)
    as_admin(cur)
    cur.execute(
        "insert into public.application (opportunity_id, user_id, status) values (%s, %s, 'saved')",
        (offers["old"], user),
    )
    cur.execute(
        "delete from public.application where opportunity_id = %s and user_id = %s",
        (offers["dropped"], user),
    )
    cur.execute(
        "update public.opportunity set title = 'Applied (v2)' where id = %s", (offers["applied"],)
    )
    cur.execute("delete from public.opportunity where id = %s", (offers["hand"],))
    note(cur, other, offers["applied"], 75)
    note(cur, user, offers["old"], 80)


def churn_twice(cur, user, offers, made) -> None:
    """Puis : le second compte supprimé (cascades), une nouvelle offre privée à la même adresse
    qu'une offre du catalogue (permis : l'adresse n'est unique qu'au catalogue), une lecture
    refaite, une ligne d'une table à identifiant généré (`generated always`)."""
    as_admin(cur)
    cur.execute("delete from auth.users where id = %s", (made["users"].pop(),))
    made["offers"].append(
        add_offer(cur, "Hand 2", "Eps", url="https://example.org/incr-applied", added_by=user)
    )
    note(cur, user, offers["applied"], 90)
    cur.execute(
        "insert into public.opportunity_merge_log "
        "(user_id, private_id, catalogue_id, url_key, private_row) "
        "values (%s, %s, %s, 'example.org/incr-hand', '{}')",
        (user, offers["hand"], offers["applied"]),
    )


def test_full_then_two_incrementals_restore_every_row(world, tmp_path: Path) -> None:
    cur, user, offers, made = world
    full, keys = base(tmp_path, "full")
    churn_once(cur, user, offers, made)
    one, keys = incr(tmp_path, full, keys, "incr-1")
    churn_twice(cur, user, offers, made)
    two, keys = incr(tmp_path, one, keys, "incr-2")
    # Peu de lignes : seulement ce qui a changé, jamais tout le catalogue.
    written = sum(len(f.read_text().splitlines()) for f in (two / "rows").glob("*.copy"))
    assert 0 < written < 200
    assert (two / "deleted" / "auth.users.txt").read_text().count("\n") == 1
    tables = tracked(two)
    expected = digests(DB_URL, tables, set())
    restore(full, one, two)
    assert digests(target_url(), tables, set()) == expected


def test_light_chain_restores_over_the_last_full_catalogue(world, tmp_path: Path) -> None:
    cur, user, offers, made = world
    full, _ = base(tmp_path, "full")
    light, keys = base(tmp_path, "light")
    churn_once(cur, user, offers, made)
    one, keys = incr(tmp_path, light, keys, "incr-1")
    # L'offre ancienne, devenue suivie, est écrite par l'incrémentale ; celle qui ne l'est plus
    # n'est pas effacée (elle est encore au catalogue).
    rows = (one / "rows" / "public.opportunity.copy").read_text()
    assert offers["old"] in rows
    deleted = (one / "deleted" / "public.opportunity.txt").read_text().splitlines()
    assert len(deleted) == 1  # l'offre privée effacée, seule
    churn_twice(cur, user, offers, made)
    two, keys = incr(tmp_path, one, keys, "incr-2")
    tables = tracked(two)
    scoped = {"public.opportunity", "public.opportunity_user"}
    expected = digests(DB_URL, tables, scoped)
    restore(light, one, two, catalogue=full)
    assert digests(target_url(), tables, scoped) == expected


def test_a_corrupt_state_is_refused_at_restore_and_heals_the_next_night(
    world, tmp_path: Path
) -> None:
    """État de chaîne amputé (bug, fichier abîmé) : ces lignes sont réécrites, mais leurs
    effacements échappent à la nuit — la reprise le refuse (comptes), jamais fausse en silence —
    et l'état écrit cette nuit-là est de nouveau exact : (avant ∩ base) ∪ écrites. Une chaîne
    rompue (mauvais maillon) est refusée avant toute écriture."""
    cur, user, offers, made = world
    full, keys = base(tmp_path, "full")
    lines = keys.read_text().splitlines()
    kept = [line for line in lines if not line.startswith("public.application\t")]
    assert len(kept) < len(lines)
    corrupt = tmp_path / "corrupt.keys"
    corrupt.write_text("\n".join(kept) + "\n")
    Path(f"{corrupt}.schema").write_text(Path(f"{keys}.schema").read_text())
    churn_once(cur, user, offers, made)
    good, good_keys = incr(tmp_path, full, keys, "incr-good")
    bad, bad_keys = incr(tmp_path, full, corrupt, "incr-bad")
    assert bad_keys.read_text() == good_keys.read_text()
    rewritten = (bad / "rows" / "public.application.copy").read_text().splitlines()
    assert len(rewritten) == 2  # toutes les candidatures encore là, pas seulement la nouvelle
    tables = tracked(good)
    expected = digests(DB_URL, tables, set())
    restore(full, good)
    assert digests(target_url(), tables, set()) == expected
    refused = restore(full, bad, ok=False)
    assert refused.returncode == 1
    assert "public.application : 3 restaurée(s), 2 attendue(s)" in refused.stdout
    (good / "meta.txt").write_text((good / "meta.txt").read_text().replace("prev=full", "prev=x"))
    broken = restore(full, good, ok=False)
    assert broken.returncode == 2 and "chaîne rompue" in broken.stderr


def test_the_nights_chain_full_incrementals_then_light_and_restore_from_the_bucket(
    world, tmp_path: Path
) -> None:
    if not all(shutil.which(tool) for tool in ("rclone", "age", "age-keygen", "initdb")):
        pytest.skip("rclone, age ou initdb absent")
    cur, user, offers, made = world
    key = tmp_path / "key.txt"
    subprocess.run(["age-keygen", "-o", str(key)], check=True, capture_output=True)
    recipient = next(
        line.split(": ")[1] for line in key.read_text().splitlines() if "public key" in line
    )
    bucket = tmp_path / "bucket"
    env = {
        "SUPABASE_DB_URL": DB_URL,
        "BACKUP_AGE_RECIPIENT": recipient,
        "RCLONE_CONFIG_BACKUPS_TYPE": "local",
        "BACKUP_S3_BUCKET": str(bucket),
        "BACKUP_SCRATCH_PORT": "54397",
        "BACKUP_CHAIN_MAX": "2",
        "RESEND_API_KEY": "",
    }

    def night() -> str:
        time.sleep(1.1)  # un nom d'archive par seconde
        before = set((bucket / "kairo").glob("*.tar.age")) if bucket.exists() else set()
        done = sh("nightly.sh", **env)
        new = set((bucket / "kairo").glob("*.tar.age")) - before
        assert len(new) == 1, done.stdout
        return new.pop().name

    chain = [night()]
    churn_once(cur, user, offers, made)
    chain.append(night())
    churn_twice(cur, user, offers, made)
    chain.append(night())
    assert [n.split("-")[1] for n in chain] == ["backup", "incr", "incr"]
    assert (bucket / "kairo" / "state" / f"{chain[-1]}.meta").read_text().count("chain=2") == 1
    assert night().startswith("kairo-light-")  # chaîne pleine : une légère recommence
    assert night().startswith("kairo-incr-")
    shutil.rmtree(bucket / "kairo" / "state")
    assert night().startswith("kairo-light-")  # état perdu : légère, jamais une erreur
    state = gzip.decompress((bucket / "kairo" / "state").glob("*.keys.gz").__next__().read_bytes())
    assert b"public.application\t" in state

    # Reprise depuis le bucket : complète + 2 incrémentales déchiffrées.
    dirs = []
    for name in chain:
        out = tmp_path / "restore" / name
        out.mkdir(parents=True)
        plain = tmp_path / f"{name}.tar"
        subprocess.run(
            ["age", "-d", "-i", str(key), "-o", str(plain), str(bucket / "kairo" / name)],
            check=True,
        )
        with tarfile.open(plain) as tar:
            tar.extractall(out, filter="data")
        dirs.append(out)
    assert meta(dirs[1], "prev") == chain[0] and meta(dirs[2], "prev") == chain[1]
    tables = tracked(dirs[2])
    restore(dirs[0], *dirs[1:])
    # Rien n'a été écrit depuis la 3e nuit : la reprise de sa chaîne rend la base telle quelle.
    assert digests(target_url(), tables, set()) == digests(DB_URL, tables, set())


def test_a_chain_is_restarted_rather_than_wrong(world, tmp_path: Path) -> None:
    """Ce qu'une incrémentale ne saurait pas rejouer juste la fait refuser (nightly.sh fait
    alors une légère) : autre base, frontière venue d'ailleurs (retour dans le temps, reprise),
    structure changée depuis la base de la chaîne."""
    cur, user, offers, made = world
    full, keys = base(tmp_path, "full")
    assert meta(full, "cluster").isdigit()

    def refused(**change: str) -> str:
        env = {**ENV, **chain_env(full, keys, "incr-x"), **change}
        out = tmp_path / "incr-x"
        shutil.rmtree(out, ignore_errors=True)
        done = subprocess.run(
            ["bash", str(BACKUP / "incr.sh"), str(out), str(tmp_path / "incr-x.keys")],
            env=env,
            capture_output=True,
            text=True,
            timeout=120,
        )
        assert done.returncode != 0, done.stdout
        return done.stderr

    assert "autre base" in refused(BACKUP_PREV_CLUSTER="1")
    assert "hors de cette base" in refused(BACKUP_SINCE=str(int(meta(full, "boundary")) + 10**7))
    assert "changées" in refused(BACKUP_PREV_SCHEMA="0" * 32)
    cur.execute("alter table public.opportunity_merge_log add column kairo_test_extra int")
    try:
        assert "changées" in refused()
    finally:
        cur.execute("alter table public.opportunity_merge_log drop column kairo_test_extra")
    incr(tmp_path, full, keys, "incr-ok")  # la même base, rien de changé : acceptée
