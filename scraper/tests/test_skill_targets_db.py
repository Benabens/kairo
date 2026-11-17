"""Tests SQL des cibles de compétences (migration 222) : une fiche de veille avec un rôle, des
priorités, des projets, des sources et une capture dans le bucket privé `skill-post-images`.

    cd scraper && ./tests/pg/embedded.sh up
    KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres \
      uv run pytest tests/test_skill_targets_db.py -q

Deux comptes, rôles et claims comme les pose PostgREST. Ignoré sans KAIRO_TEST_DB_URL.
"""

from __future__ import annotations

import json
import os
import uuid

import pytest

from tests.pgtenancy import as_admin, as_user, make_user

DB_URL = os.environ.get("KAIRO_TEST_DB_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

BUCKET = "skill-post-images"
PUT_OBJECT = "insert into storage.objects (bucket_id, name) values (%s, %s)"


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
    cur = db.cursor()
    as_admin(cur)
    return make_user(cur, "alice@example.org"), make_user(cur, "bob@example.org")


def refused(db, do, *, why: str) -> None:
    import psycopg

    with pytest.raises(psycopg.Error, match=why), db.transaction():
        do(db.cursor())


def target(cur, **cols) -> str:
    cols = {"summary": "Ce que je viserais pour devenir Forward Deployed Engineer.", **cols}
    for k in ("skill_priority", "projects", "sources"):
        if k in cols and not isinstance(cols[k], str):
            cols[k] = json.dumps(cols[k])
    names = list(cols)
    cur.execute(
        f"insert into public.skill_post ({', '.join(names)}) "
        f"values ({', '.join(['%s'] * len(names))}) returning id",
        tuple(cols.values()),
    )
    return str(cur.fetchone()[0])


GOOD = {
    "role": "Forward Deployed Engineer",
    "skills": ["Python", "Kubernetes"],
    "skill_priority": {"Python": "core", "Kubernetes": "useful"},
    "projects": [{"title": "Déployer un agent chez un client fictif", "done": False}],
    "sources": [{"url": "https://www.linkedin.com/posts/x-2", "author": "A. Martin"}],
    "notes": "À refaire avant janvier.",
}


def test_une_cible_complete_s_ecrit_et_reste_au_compte(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    tid = target(cur, **GOOD)
    cur.execute(
        "select role, skill_priority, projects, sources from public.skill_post where id = %s",
        (tid,),
    )
    role, prio, projects, sources = cur.fetchone()
    assert role == "Forward Deployed Engineer"
    assert prio == {"Python": "core", "Kubernetes": "useful"}
    assert projects[0]["done"] is False and sources[0]["author"] == "A. Martin"
    # Une fiche d'avant (sans rôle) garde ses valeurs par défaut.
    plain = target(cur, skills=["SQL"])
    cur.execute(
        "select role, skill_priority, projects, sources, notes"
        " from public.skill_post where id = %s",
        (plain,),
    )
    assert cur.fetchone() == (None, {}, [], [], None)
    as_user(cur, bob)
    cur.execute("select count(*) from public.skill_post")
    assert cur.fetchone() == (0,)


@pytest.mark.parametrize(
    ("cols", "why"),
    [
        ({"role": "  "}, "skill_post_role_check"),
        ({"skill_priority": {"Python": "urgent"}}, "skill_post_priority_check"),
        ({"skill_priority": ["Python"]}, "skill_post_priority_check"),
        ({"projects": [{"title": "", "done": False}]}, "skill_post_projects_check"),
        ({"projects": [{"title": "Un projet"}]}, "skill_post_projects_check"),
        (
            {"projects": [{"title": "Un projet", "done": False, "html": "<b>"}]},
            "skill_post_projects_check",
        ),
        (
            {"projects": [{"title": f"P{i}", "done": False} for i in range(31)]},
            "skill_post_projects_check",
        ),
        ({"sources": [{"url": "http://insecure.example"}]}, "skill_post_sources_check"),
        ({"sources": [{"url": "https://x.example", "title": ""}]}, "skill_post_sources_check"),
        (
            {"sources": [{"url": f"https://x.example/{i}"} for i in range(11)]},
            "skill_post_sources_check",
        ),
        ({"notes": "x" * 2001}, "skill_post_notes_check"),
    ],
)
def test_une_forme_inattendue_est_refusee(db, people, cols, why):
    alice, _ = people
    refused(db, lambda c: (as_user(c, alice), target(c, **cols)), why=why)


def test_la_capture_vit_au_seul_chemin_de_sa_fiche(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    fid = str(uuid.uuid4())
    path = f"{alice}/{fid}.png"
    target(
        cur,
        id=fid,
        image_path=path,
        image_mime="image/png",
        image_bytes=120_000,
        image_sha256="b" * 64,
    )
    # Un autre chemin, une extension qui ne suit pas le type, un champ sans les autres : refusés.
    other = str(uuid.uuid4())
    for cols in (
        {
            "id": other,
            "image_path": f"{alice}/autre.png",
            "image_mime": "image/png",
            "image_bytes": 1,
        },
        {
            "id": other,
            "image_path": f"{alice}/{other}.jpg",
            "image_mime": "image/png",
            "image_bytes": 1,
        },
        {"id": other, "image_path": f"{alice}/{other}.png"},
        {"id": other, "image_sha256": "c" * 64},
        {
            "id": other,
            "image_path": f"{alice}/{other}.png",
            "image_mime": "image/png",
            "image_bytes": 1,
            "image_sha256": "PAS-UNE-EMPREINTE",
        },
        {
            "id": other,
            "image_path": f"{alice}/{other}.png",
            "image_mime": "image/png",
            "image_bytes": 6_000_000,
        },
    ):
        refused(
            db, lambda c, cols=cols: (as_user(c, alice), target(c, **cols)), why="skill_post_image"
        )
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            target(
                c,
                id=other,
                image_path=f"{alice}/{other}.gif",
                image_mime="image/gif",
                image_bytes=1,
            ),
        ),
        why="skill_post_image",
    )
    # Le dépôt : au chemin de la fiche, oui ; ailleurs dans son dossier, non.
    cur.execute(PUT_OBJECT, (BUCKET, path))
    refused(
        db,
        lambda c: (
            as_user(c, alice),
            c.execute(PUT_OBJECT, (BUCKET, f"{alice}/{uuid.uuid4()}.png")),
        ),
        why="row-level security",
    )
    # Bob ne la voit pas, ne la retire pas, ne dépose rien chez Alice.
    as_user(cur, bob)
    cur.execute("select count(*) from storage.objects where bucket_id = %s", (BUCKET,))
    assert cur.fetchone() == (0,)
    cur.execute("delete from storage.objects where bucket_id = %s", (BUCKET,))
    assert cur.rowcount == 0
    refused(
        db,
        lambda c: (as_user(c, bob), c.execute(PUT_OBJECT, (BUCKET, path))),
        why="row-level security",
    )
    as_user(cur, alice)
    cur.execute("delete from storage.objects where bucket_id = %s and name = %s", (BUCKET, path))
    assert cur.rowcount == 1


def test_le_bucket_des_captures_de_veille_est_prive_et_borne(db):
    cur = db.cursor()
    as_admin(cur)
    cur.execute(
        "select public, file_size_limit, allowed_mime_types from storage.buckets where id = %s",
        (BUCKET,),
    )
    assert cur.fetchone() == (False, 5_242_880, ["image/jpeg", "image/png", "image/webp"])


def inbox(cur, post_id: str, data: bytes = b"\x89PNG\r\n\x1a\n" + b"0" * 32, **cols) -> None:
    cols = {
        "post_id": post_id,
        "mime": "image/png",
        "bytes": len(data),
        "data": data,
        "sha256": "a" * 64,
        **cols,
    }
    names = list(cols)
    cur.execute(
        f"insert into public.skill_post_image_inbox ({', '.join(names)}) "
        f"values ({', '.join(['%s'] * len(names))})",
        tuple(cols.values()),
    )


def test_une_capture_en_attente_vise_une_fiche_du_compte_et_part_avec_elle(db, people):
    alice, bob = people
    cur = db.cursor()
    as_user(cur, alice)
    hers = target(cur, **GOOD)
    inbox(cur, hers)
    # Une seule capture en attente par fiche ; la taille annoncée est celle des octets.
    refused(db, lambda c: (as_user(c, alice), inbox(c, hers)), why="skill_post_image_inbox_pkey")
    other = target(cur, skills=["Go"])
    refused(
        db,
        lambda c: (as_user(c, alice), inbox(c, other, bytes=3)),
        why="skill_post_image_inbox_size",
    )
    refused(
        db,
        lambda c: (as_user(c, alice), inbox(c, other, mime="image/gif")),
        why="skill_post_image_inbox_mime_check",
    )
    # Bob : ni lire, ni viser la fiche d'Alice.
    as_user(cur, bob)
    cur.execute("select count(*) from public.skill_post_image_inbox")
    assert cur.fetchone() == (0,)
    refused(
        db, lambda c: (as_user(c, bob), inbox(c, other)), why="skill_post_image_inbox_post_fkey"
    )
    # La fiche retirée : sa capture en attente aussi.
    as_user(cur, alice)
    cur.execute("delete from public.skill_post where id = %s", (hers,))
    cur.execute("select count(*) from public.skill_post_image_inbox")
    assert cur.fetchone() == (0,)


def test_vingt_captures_en_attente_au_plus(db, people):
    alice, _ = people
    cur = db.cursor()
    as_user(cur, alice)
    for _ in range(20):
        inbox(cur, target(cur, skills=["Go"]))
    last = target(cur, skills=["Go"])
    refused(db, lambda c: (as_user(c, alice), inbox(c, last)), why="skill_post_image_inbox_cap")
