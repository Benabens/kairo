"""Les LaunchAgents des workers du Mac (30/11, chantier egress) : Python du venv lancé
directement — `launchctl kickstart -k` doit tuer LE worker, pas un `uv` qui laisserait Python
orphelin (deux workers sur la même file) — et les clés lues dans Bitwarden par le worker."""

from __future__ import annotations

import plistlib
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parents[1]
WORKERS = sorted(HERE.glob("com.ben.kairo-*.plist"))
PYTHON_AGENTS = [p for p in WORKERS if "nightly" not in p.name]


def test_every_python_agent_is_listed() -> None:
    names = {p.name for p in PYTHON_AGENTS}
    for agent in ("capture-worker", "copilot-worker", "llm-worker", "mail-sync"):
        assert f"com.ben.kairo-{agent}.plist" in names


@pytest.mark.parametrize("path", PYTHON_AGENTS, ids=lambda p: p.stem)
def test_python_is_launched_directly_never_through_uv(path: Path) -> None:
    agent = plistlib.loads(path.read_bytes())
    args = agent["ProgramArguments"]
    assert args[0].endswith("/scraper/.venv/bin/python3")
    assert not any(a.endswith("/uv") for a in args)
    assert args[1].endswith(".py") and (HERE / args[1]).is_file()


@pytest.mark.parametrize("path", PYTHON_AGENTS, ids=lambda p: p.stem)
def test_keys_come_from_bitwarden_in_process_and_none_is_written_here(path: Path) -> None:
    agent = plistlib.loads(path.read_bytes())
    env = agent["EnvironmentVariables"]
    assert env["KAIRO_SECRETS_FROM_BWS"] == "1"
    assert env["PYTHONUNBUFFERED"] == "1"
    text = path.read_text(encoding="utf-8")
    for marker in ("SERVICE_ROLE", "postgresql://", "BWS_ACCESS_TOKEN", "@"):
        assert marker not in text
