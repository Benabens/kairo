"""Garde-fou de la lecture des programmes de recherche (`research_watch.py`).

Du 02/11 au 15/12/2026, aucune page n'a été lue et personne n'a été prévenu. La garde alerte
quand des pages attendent ET qu'aucune lecture n'a abouti depuis N jours, ou qu'un job reste
ouvert plus de N jours. Faux client de base, horloge injectée : rien ne touche la prod.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import research_watch

NOW = datetime(2026, 12, 15, 9, 0, tzinfo=UTC)


def ago(days: float) -> str:
    return (NOW - timedelta(days=days)).isoformat()


class Query:
    """Le sous-ensemble de PostgREST que lit la garde : filtres, tri, limite."""

    def __init__(self, rows: list[dict]) -> None:
        self.rows = list(rows)

    def select(self, *_a, **_k):
        return self

    def eq(self, col, value):
        self.rows = [r for r in self.rows if r.get(col) == value]
        return self

    def in_(self, col, values):
        self.rows = [r for r in self.rows if r.get(col) in values]
        return self

    def order(self, col, *, desc=False):
        self.rows.sort(key=lambda r: r[col], reverse=desc)
        return self

    def limit(self, n):
        self.rows = self.rows[:n]
        return self

    def execute(self):
        class Res:
            data = self.rows

        return Res


class Client:
    def __init__(self, jobs: list[dict]) -> None:
        self.jobs = jobs

    def table(self, name: str) -> Query:
        assert name == "llm_job"
        return Query(self.jobs)


def job(status: str, *, created: float = 0, finished: float | None = None, kind="research_read"):
    return {
        "kind": kind,
        "status": status,
        "created_at": ago(created),
        "finished_at": None if finished is None else ago(finished),
    }


def run(jobs: list[dict], pending: int, *, days: int = 3) -> tuple[str, list[str]]:
    alerts: list[str] = []

    def alert(message: str, *, fingerprint: list[str], **_kw) -> bool:
        alerts.append(fingerprint[0])
        return True

    verdict = research_watch.watch(
        Client(jobs),
        pending=[{"id": str(i)} for i in range(pending)],
        now=NOW,
        days=days,
        alert=alert,
        log=lambda *_: None,
    )
    return verdict, alerts


def test_pages_waiting_and_last_read_older_than_n_days_alerts() -> None:
    verdict, alerts = run([job("done", created=40, finished=40)], pending=2)
    assert verdict == "no-read"
    assert alerts == ["research-read-silent"]


def test_pages_waiting_and_nothing_ever_read_alerts() -> None:
    verdict, alerts = run([], pending=1)
    assert verdict == "no-read"
    assert alerts == ["research-read-silent"]


def test_a_job_open_for_more_than_n_days_alerts() -> None:
    jobs = [job("done", created=9, finished=9), job("queued", created=4)]
    verdict, alerts = run(jobs, pending=1)
    assert verdict == "stuck"
    assert alerts == ["research-read-stuck"]


def test_a_stuck_job_alerts_even_with_no_page_left_to_read() -> None:
    verdict, alerts = run([job("running", created=5)], pending=0)
    assert verdict == "stuck"
    assert alerts == ["research-read-stuck"]


def test_nothing_to_read_is_silent() -> None:
    verdict, alerts = run([job("done", created=40, finished=40)], pending=0)
    assert verdict == "ok"
    assert alerts == []


def test_a_recent_read_is_silent() -> None:
    verdict, alerts = run([job("done", created=2, finished=2)], pending=3)
    assert verdict == "ok"
    assert alerts == []


def test_a_young_open_job_is_a_read_on_its_way() -> None:
    # Enfilé hier : le worker du Mac n'a pas encore eu sa chance ; la règle « bloqué » prend le
    # relais au bout de N jours.
    jobs = [job("done", created=40, finished=40), job("waiting", created=1)]
    verdict, alerts = run(jobs, pending=3)
    assert verdict == "ok"
    assert alerts == []


def test_other_job_kinds_do_not_count() -> None:
    jobs = [
        job("done", created=0, finished=0, kind="rescore"),
        job("queued", created=9, kind="score"),
    ]
    verdict, alerts = run(jobs, pending=1)
    assert verdict == "no-read"
    assert alerts == ["research-read-silent"]


def test_the_threshold_is_configurable() -> None:
    jobs = [job("done", created=2, finished=2)]
    assert run(jobs, pending=1, days=1)[0] == "no-read"
    assert run(jobs, pending=1, days=3)[0] == "ok"


def test_days_come_from_the_environment(monkeypatch) -> None:
    monkeypatch.delenv("KAIRO_RESEARCH_READ_ALERT_DAYS", raising=False)
    assert research_watch.alert_days() == 3
    monkeypatch.setenv("KAIRO_RESEARCH_READ_ALERT_DAYS", "7")
    assert research_watch.alert_days() == 7
    monkeypatch.setenv("KAIRO_RESEARCH_READ_ALERT_DAYS", "n'importe quoi")
    assert research_watch.alert_days() == 3
