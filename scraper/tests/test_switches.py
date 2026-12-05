"""Interrupteurs côté scraper et workers (migration 236, docs/SWITCHES.md) : `switches.is_on`."""

from __future__ import annotations

import pytest

import switches


@pytest.fixture(autouse=True)
def _fresh():
    switches._memo.clear()
    yield
    switches._memo.clear()


def reader(values, calls):
    def read(_client):
        calls.append(1)
        if isinstance(values, Exception):
            raise values
        return values

    return read


def test_a_switch_set_to_false_is_off_the_others_on():
    calls: list[int] = []
    read = reader({"scan": False, "ai_scoring": True}, calls)
    assert switches.is_on("scan", object(), read=read, clock=lambda: 0) is False
    assert switches.is_on("ai_scoring", object(), read=read, clock=lambda: 0) is True
    assert switches.is_on("gmail_sync", object(), read=read, clock=lambda: 0) is True


def test_one_read_per_minute():
    calls: list[int] = []
    read = reader({"scan": False}, calls)
    for t in (0, 30, 59):
        switches.is_on("scan", object(), read=read, clock=lambda t=t: t)
    assert len(calls) == 1
    switches.is_on("scan", object(), read=read, clock=lambda: 61)
    assert len(calls) == 2


def test_database_down_or_migration_missing_means_on():
    calls: list[int] = []
    read = reader(RuntimeError("function kairo_switches does not exist"), calls)
    assert switches.is_on("ai_scoring", object(), read=read, clock=lambda: 0) is True
    # nouvel essai au bout de 10 s, pas avant
    switches.is_on("ai_scoring", object(), read=read, clock=lambda: 5)
    assert len(calls) == 1
    switches.is_on("ai_scoring", object(), read=read, clock=lambda: 11)
    assert len(calls) == 2


def test_without_client_everything_is_on():
    assert switches.is_on("scan", None) is True


def test_unknown_name_is_a_programming_error():
    with pytest.raises(ValueError):
        switches.is_on("everything", None)


def test_the_worker_leaves_cut_jobs_in_the_queue(monkeypatch):
    import llm_worker

    state = {"ai_scoring": False, "gmail_sync": True}
    monkeypatch.setattr(switches, "is_on", lambda name, client=None, **_: state.get(name, True))
    paused = llm_worker.paused_kinds(object())
    assert "rescore" in paused and "score" in paused
    assert "mail_gmail" not in paused
    assert "capture_extract" not in paused and "rerank" not in paused
    state.update(ai_scoring=True, gmail_sync=False)
    assert llm_worker.paused_kinds(object()) == ("mail_gmail",)


def test_the_owner_nightly_rescore_and_requirements_stop_when_ai_scoring_is_cut(monkeypatch, capsys):
    import db
    import requirements
    import rescore

    monkeypatch.setattr(switches, "is_on", lambda name, client=None, **_: name != "ai_scoring")
    monkeypatch.setattr(db, "get_client", lambda: object())

    def boom(*_a, **_k):
        raise AssertionError("aucune lecture ni appel après la coupure")

    monkeypatch.setattr(db, "merge_profile_from_db", boom)
    monkeypatch.setattr(requirements, "profile_for", lambda _c: {})
    monkeypatch.setattr(requirements.routing, "resolve_for_user", boom)
    for mod, argv in ((rescore, ["rescore.py", "--limit", "0"]), (requirements, ["requirements.py", "--days", "60"])):
        monkeypatch.setattr("sys.argv", argv)
        mod.main()
    out = capsys.readouterr().out
    assert out.count("interrupteur « ai_scoring » coupé") == 2
