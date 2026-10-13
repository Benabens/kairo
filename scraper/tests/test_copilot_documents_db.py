"""Tests SQL — le relevé de notes dans le stockage privé du compte (migration 113).

La 050 n'admettait à l'écriture que deux noms dans `apply-documents/<compte>/` : `cv.pdf` et
`cover-letter.pdf`. Le relevé de notes (série du 13/10, point 16) en est un troisième, à son nom
fixe — toujours pas un espace de stockage libre, toujours chacun son dossier.

Ignoré sans KAIRO_TEST_DB_URL (jamais la prod) — voir tests/pg/embedded.sh. Tout se joue dans
une transaction annulée à la fin.
"""

from __future__ import annotations

import pytest

from tests.test_apply_cloud_db import (  # noqa: F401 — `db` : fixture
    DB_URL,
    as_user,
    db,
    refused,
    user,
)

pytestmark = pytest.mark.skipif(not DB_URL, reason="KAIRO_TEST_DB_URL non défini")

PUT = "insert into storage.objects (bucket_id, name) values (%s, %s)"
BUCKET = "apply-documents"


def test_an_account_deposits_its_transcript_and_only_its_own(db):  # noqa: F811
    cur = db.cursor()
    alice, bob = user(cur, "alice@example.com"), user(cur, "bob@example.com")
    as_user(cur, alice)
    for name in ("cv.pdf", "cover-letter.pdf", "transcript.pdf"):
        cur.execute(PUT, (BUCKET, f"{alice}/{name}"))
    assert "row-level security" in refused(
        db, lambda: cur.execute(PUT, (BUCKET, f"{bob}/transcript.pdf"))
    )
    # Elle lit le sien, pas celui d'un autre.
    as_user(cur, bob)
    cur.execute(PUT, (BUCKET, f"{bob}/transcript.pdf"))
    cur.execute("select name from storage.objects where bucket_id = %s", (BUCKET,))
    assert [row[0] for row in cur.fetchall()] == [f"{bob}/transcript.pdf"]


def test_three_documents_at_their_fixed_names_still_not_a_free_storage(db):  # noqa: F811
    cur = db.cursor()
    alice = user(cur, "alice@example.com")
    as_user(cur, alice)
    for name in ("transcript.docx", "sous/transcript.pdf", "transcript.pdf.exe", "releve.pdf"):
        assert "row-level security" in refused(
            db, lambda n=name: cur.execute(PUT, (BUCKET, f"{alice}/{n}"))
        ), name


def test_a_transcript_can_be_replaced_and_removed_by_its_account(db):  # noqa: F811
    cur = db.cursor()
    alice, bob = user(cur, "alice@example.com"), user(cur, "bob@example.com")
    as_user(cur, alice)
    cur.execute(PUT, (BUCKET, f"{alice}/transcript.pdf"))
    # Remplacer : le nom reste le sien ; le renommer vers un autre nom est refusé.
    cur.execute(
        "update storage.objects set name = name where bucket_id = %s and name = %s",
        (BUCKET, f"{alice}/transcript.pdf"),
    )
    assert cur.rowcount == 1
    assert "row-level security" in refused(
        db,
        lambda: cur.execute(
            "update storage.objects set name = %s where bucket_id = %s and name = %s",
            (f"{alice}/autre.pdf", BUCKET, f"{alice}/transcript.pdf"),
        ),
    )
    # Un autre compte ne le retire pas ; elle, si.
    as_user(cur, bob)
    cur.execute("delete from storage.objects where name = %s", (f"{alice}/transcript.pdf",))
    assert cur.rowcount == 0
    as_user(cur, alice)
    cur.execute("delete from storage.objects where name = %s", (f"{alice}/transcript.pdf",))
    assert cur.rowcount == 1
