"""L'alerte d'échec de la sauvegarde (`scripts/backup/nightly.sh`) : le corps tout fait
(`alert.json`, gabarit commun des e-mails techniques) reste un JSON valide une fois posés
l'expéditeur, le destinataire et l'étape — même avec des caractères que sed ou JSON lisent.
`curl` est remplacé : rien ne part."""

from __future__ import annotations

import json
import os
import stat
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NIGHTLY = ROOT / "scripts" / "backup" / "nightly.sh"
TRICKY_FROM = 'Kairo (ops) <ops@kairocareer.app> & "x" | \\y'


def run_failing_night(tmp_path: Path, **env: str) -> dict | None:
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    body = tmp_path / "body.json"
    curl = bin_dir / "curl"
    curl.write_text(f"#!/bin/sh\ncat > '{body}'\nprintf 200\n", encoding="utf-8")
    curl.chmod(curl.stat().st_mode | stat.S_IEXEC)
    base = {"PATH": f"{bin_dir}:/usr/bin:/bin", "HOME": str(tmp_path), "LANG": "C.UTF-8"}
    # Sans SUPABASE_DB_URL, la nuit s'arrête à l'étape « réglages », avant tout réseau.
    done = subprocess.run(
        ["bash", str(NIGHTLY)], env={**base, **env}, capture_output=True, text=True, timeout=60
    )
    assert done.returncode == 1, done.stderr
    return json.loads(body.read_text(encoding="utf-8")) if body.exists() else None


def test_the_failure_mail_is_valid_json_with_the_stage_named(tmp_path: Path) -> None:
    sent = run_failing_night(
        tmp_path,
        RESEND_API_KEY="re_test",
        KAIRO_ALERT_TO="ben@example.test",
        KAIRO_OPS_FROM=TRICKY_FROM,
    )
    assert sent is not None
    assert sent["from"] == TRICKY_FROM and sent["to"] == ["ben@example.test"]
    assert sent["subject"] == "Échec : sauvegarde de la nuit"
    assert "l'étape « réglages »" in sent["text"] and "réglages" in sent["html"]
    assert "__" not in json.dumps(sent)  # plus aucun repère à remplir


def test_without_a_mail_key_the_failure_stays_in_the_log(tmp_path: Path) -> None:
    assert run_failing_night(tmp_path, KAIRO_ALERT_TO="ben@example.test") is None


def test_the_image_ships_the_mail_body() -> None:
    dockerfile = (NIGHTLY.parent / "Dockerfile").read_text(encoding="utf-8")
    assert "alert.json" in next(line for line in dockerfile.splitlines() if line.startswith("COPY"))
    assert os.path.exists(NIGHTLY.parent / "alert.json")
