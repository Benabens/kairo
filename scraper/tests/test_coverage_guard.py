"""Garde-fou de couverture (`coverage_guard.py`) : une firme de tête dont Kairo ne tient aucun stage
de sa page carrière, et dont la source officielle n'a pas été lue avec succès depuis
plusieurs jours (ou n'existe pas), est signalée au propriétaire. Pour qu'un trou comme
Citadel (aucun stage officiel, douze copies LinkedIn) ne passe plus inaperçu."""

from __future__ import annotations

import unittest
from datetime import UTC, datetime, timedelta

import coverage_guard as coverage
from scoring import top_firms

NOW = datetime(2026, 10, 20, 22, 0, tzinfo=UTC)
CATALOGUE = top_firms.load()


def ago(days: float) -> str:
    return (NOW - timedelta(days=days)).isoformat()


def source(company: str, slug: str, *, ok: str | None, error: str | None = None) -> dict:
    return {"company": company, "source": f"ats:greenhouse:{slug}", "last_ok_at": ok,
            "last_error": error}


def internship(company: str, source_name: str) -> dict:
    return {"company": company, "source": source_name}


SOURCES = [
    source("Five Rings", "fiveringsllc", ok=ago(0.5)),
    source("Akuna Capital", "akunacapital", ok=ago(5), error="HTTP 500"),
    source("Optiver", "optiverus", ok=ago(5), error="RuntimeError: injoignable"),
]
OPEN_INTERNSHIPS = [
    internship("Citadel Securities", "linkedin"),
    internship("Citadel", "linkedin"),
    internship("Optiver", "ats:greenhouse:optiverus"),
    internship("Optiver", "ats:greenhouse:optiverus"),
    internship("AKUNA CAPITAL", "linkedin"),
]


def by_firm(gaps: list[coverage.Gap]) -> dict[str, coverage.Gap]:
    return {gap.firm: gap for gap in gaps}


class GapTests(unittest.TestCase):
    def setUp(self) -> None:
        self.gaps = by_firm(
            coverage.gaps(CATALOGUE, SOURCES, OPEN_INTERNSHIPS, now=NOW, stale_days=3)
        )

    def test_a_firm_without_any_official_source_is_signalled_with_its_reason(self) -> None:
        held = [internship("Google DeepMind", "linkedin")]
        gap = by_firm(coverage.gaps(CATALOGUE, [], held, now=NOW, stale_days=3))["Google DeepMind"]
        self.assertEqual(gap.kind, "uncovered")
        self.assertIn("Google Careers", gap.reason)  # la raison écrite au catalogue
        self.assertEqual((gap.direct, gap.copies), (0, 1))

    def test_a_source_not_read_for_days_with_no_internship_held_is_signalled(self) -> None:
        gap = self.gaps["Akuna Capital"]
        self.assertEqual(gap.kind, "stale")
        self.assertEqual(gap.last_ok_at, ago(5))
        self.assertIn("HTTP 500", gap.reason)
        self.assertEqual(gap.sources, ("ats:greenhouse:akunacapital",))
        self.assertEqual((gap.direct, gap.copies), (0, 1))

    def test_a_source_read_today_with_nothing_open_is_fine(self) -> None:
        self.assertNotIn("Five Rings", self.gaps)

    def test_internships_held_from_the_careers_page_silence_the_alarm(self) -> None:
        # La source est en panne depuis 5 jours, mais ses stages ouverts sont au catalogue.
        self.assertNotIn("Optiver", self.gaps)

    def test_a_firm_followed_by_hand_is_said_so(self) -> None:
        # Décision de Ben du 21/10 : Balyasny se suit à la main (portail Salesforce) ; Goldman
        # Sachs (robots.txt) et Jefferies (défi anti-robot) aussi.
        found = by_firm(coverage.gaps(CATALOGUE, [], [], now=NOW, stale_days=3))
        for firm in ("Balyasny", "Goldman Sachs", "Jefferies"):
            self.assertEqual(found[firm].kind, "manual", firm)
            self.assertTrue(found[firm].reason, firm)

    def test_the_gaps_come_unexpected_first_then_unread_then_by_hand(self) -> None:
        kinds = [gap.kind for gap in coverage.gaps(CATALOGUE, SOURCES, [], now=NOW, stale_days=3)]
        order = {"stale": 0, "uncovered": 1, "manual": 2}
        self.assertEqual(kinds, sorted(kinds, key=order.__getitem__))

    def test_only_an_aggregator_copy_counts_as_a_copy(self) -> None:
        held = [internship("Citadel", "linkedin"), internship("Citadel", "custom:programs")]
        gap = by_firm(coverage.gaps(CATALOGUE, [], held, now=NOW, stale_days=3))["Citadel"]
        self.assertEqual((gap.direct, gap.copies), (0, 1))

    def test_a_source_never_read_counts_as_not_read(self) -> None:
        fresh = [source("Radix Trading", "radixuniversity", ok=None)]
        gap = by_firm(coverage.gaps(CATALOGUE, fresh, [], now=NOW, stale_days=3))["Radix Trading"]
        self.assertEqual((gap.kind, gap.last_ok_at), ("stale", None))

    def test_the_gaps_come_unexpected_first(self) -> None:
        kinds = [gap.kind for gap in coverage.gaps(CATALOGUE, SOURCES, OPEN_INTERNSHIPS,
                                                   now=NOW, stale_days=3)]
        self.assertEqual(kinds, sorted(kinds, key=lambda k: k != "stale"))

    def test_the_report_is_plain_json(self) -> None:
        report = coverage.report(
            coverage.gaps(CATALOGUE, SOURCES, OPEN_INTERNSHIPS, now=NOW, stale_days=3),
            now=NOW, stale_days=3,
        )
        self.assertEqual(report["stale_days"], 3)
        self.assertEqual(report["checked_at"], NOW.isoformat(timespec="seconds"))
        akuna = next(g for g in report["gaps"] if g["firm"] == "Akuna Capital")
        self.assertEqual(akuna["kind"], "stale")
        self.assertEqual(akuna["sources"], ["ats:greenhouse:akunacapital"])


class _Query:
    """Le sous-ensemble du client Supabase que lit le garde-fou, sur des lignes en mémoire."""

    def __init__(self, rows: list[dict], log: list) -> None:
        self.rows, self.log, self.payload = rows, log, None
        self.window: tuple[int, int] | None = None

    def select(self, *_):
        return self

    def order(self, *_):
        return self

    def eq(self, column, value):
        self.rows = [r for r in self.rows if r.get(column) == value]
        return self

    def is_(self, column, value):
        assert value == "null"
        self.rows = [r for r in self.rows if r.get(column) is None]
        return self

    def range(self, start, end):
        self.window = (start, end)
        return self

    def update(self, payload):
        self.payload = payload
        return self

    def execute(self):
        if self.payload is not None:
            self.log.append((self.rows, self.payload))
            return self
        rows = self.rows if self.window is None else self.rows[self.window[0]:self.window[1] + 1]
        return type("Result", (), {"data": rows})()


class _Base:
    def __init__(self, tables: dict[str, list[dict]], *, down: bool = False) -> None:
        self.tables, self.down, self.log = tables, down, []

    def table(self, name: str) -> _Query:
        if self.down:
            raise RuntimeError("base injoignable")
        return _Query(list(self.tables.get(name, [])), self.log)


BASE = {
    "source_registry": [
        {"provider": "greenhouse", "slug": "akunacapital", "origin": "audit", "status": "active",
         "last_ok_at": ago(6), "last_error": "HTTP 404"},
        {"provider": "greenhouse", "slug": "optiverus", "origin": "audit", "status": "active",
         "last_ok_at": ago(0.2), "last_error": None},
    ],
    "opportunity": [
        {"company": "Optiver", "source": "ats:greenhouse:optiverus", "space": "internship",
         "expired_at": None, "added_by": None},
        {"company": "Citadel", "source": "linkedin", "space": "internship",
         "expired_at": None, "added_by": None},
        {"company": "Citadel", "source": "custom:manual", "space": "internship",
         "expired_at": None, "added_by": "un-compte"},  # ajout à la main : ne compte pas
    ],
    "scrape_run": [{"id": "run-1", "source_metrics": {"boards": {}}}],
}


class CheckTests(unittest.TestCase):
    """`check` : registre (fichier + table), santé des sources, stages ouverts du catalogue."""

    def test_reads_the_registry_and_the_catalogue(self) -> None:
        found = {g["firm"]: g for g in coverage.check(_Base(BASE), now=NOW)["gaps"]}
        self.assertEqual(found["Akuna Capital"]["kind"], "stale")
        self.assertIn("HTTP 404", found["Akuna Capital"]["reason"])
        # Citadel est au registre (connecteur du 21/10) mais sa source n'a jamais été lue.
        self.assertEqual((found["Citadel"]["kind"], found["Citadel"]["copies"]), ("stale", 1))
        self.assertIn("jamais lue", found["Citadel"]["reason"])
        self.assertNotIn("Optiver", found)

    def test_a_base_that_does_not_answer_never_stops_the_run(self) -> None:
        self.assertIsNone(coverage.check(_Base(BASE, down=True), now=NOW))

    def test_the_report_joins_the_metrics_of_the_run(self) -> None:
        base = _Base(BASE)
        found = coverage.check(base, now=NOW)
        coverage.record(base, "run-1", {"boards": {}}, found)
        rows, payload = base.log[-1]
        self.assertEqual([r["id"] for r in rows], ["run-1"])
        self.assertEqual(payload, {"source_metrics": {"boards": {}, "coverage": found}})


if __name__ == "__main__":
    unittest.main()
