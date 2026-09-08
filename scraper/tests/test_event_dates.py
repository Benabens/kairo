"""Dates d'événement (starts_at / ends_at) ≠ deadline de candidature — BLOC 1."""

from __future__ import annotations

import unittest

from backfill_dates import parse_event_dates, plan_backfill
from db import event_end_date
from ingest import to_payload
from sources.base import RawOpportunity
from sources.confs_tech import ConfsTechSource
from sources.devpost import DevpostSource


class EventDateModelTests(unittest.TestCase):
    def test_csv_exposes_event_window_columns(self) -> None:
        cols = RawOpportunity.csv_columns()
        for c in ("deadline", "starts_at", "ends_at"):
            self.assertIn(c, cols)

    def test_devpost_fills_event_window_but_never_deadline(self) -> None:
        rows = DevpostSource()._items([{
            "title": "AI Builders Hack",
            "themes": [],
            "submission_period_dates": "Jul 27 - 29, 2026",
            "displayed_location": {"location": "Online", "icon": "globe"},
        }])
        self.assertEqual((rows[0].starts_at, rows[0].ends_at), ("2026-07-27", "2026-07-29"))
        self.assertIsNone(rows[0].deadline)

    def test_devpost_without_dates_stays_null(self) -> None:
        rows = DevpostSource()._items([{"title": "AI Builders Hack", "themes": []}])
        self.assertIsNone(rows[0].starts_at)
        self.assertIsNone(rows[0].ends_at)
        self.assertIsNone(rows[0].deadline)

    def test_conference_window_plus_open_cfp_as_real_deadline(self) -> None:
        rows = ConfsTechSource()._items(
            [{"name": "Security Summit", "startDate": "2027-01-10",
              "endDate": "2027-01-12", "cfpEndDate": "2026-11-01"}],
            "security", "2026-06-01", set(),
        )
        r = rows[0]
        self.assertEqual((r.starts_at, r.ends_at), ("2027-01-10", "2027-01-12"))
        self.assertEqual(r.deadline, "2026-11-01")

    def test_conference_closed_cfp_gives_no_deadline_but_keeps_window(self) -> None:
        rows = ConfsTechSource()._items(
            [{"name": "Security Summit", "startDate": "2027-01-10", "cfpEndDate": "2026-05-01"}],
            "security", "2026-06-01", set(),
        )
        self.assertIsNone(rows[0].deadline)
        self.assertEqual((rows[0].starts_at, rows[0].ends_at), ("2027-01-10", "2027-01-10"))


class BackfillParsingTests(unittest.TestCase):
    def test_parses_iso_range_from_mlh_and_confs_descriptions(self) -> None:
        self.assertEqual(
            parse_event_dates("Hackathon MLH · du 2026-09-26 au 2026-09-27"),
            ("2026-09-26", "2026-09-27"),
        )

    def test_parses_devpost_submission_window(self) -> None:
        self.assertEqual(
            parse_event_dates("Design, ML — Prix : $0 — Soumissions : Jul 27 - 29, 2026"),
            ("2026-07-27", "2026-07-29"),
        )
        self.assertEqual(
            parse_event_dates("Soumissions : Dec 14, 2026 - Jan 10, 2027"),
            ("2026-12-14", "2027-01-10"),
        )

    def test_description_without_date_stays_null(self) -> None:
        self.assertEqual(parse_event_dates("Conférence sans date"), (None, None))
        self.assertEqual(parse_event_dates(None), (None, None))

    def test_plan_never_overwrites_and_never_invents(self) -> None:
        rows = [
            {"id": "a", "starts_at": "2026-01-01", "description": "du 2030-01-01 au 2030-01-02"},
            {"id": "b", "starts_at": None, "description": "du 2026-09-26 au 2026-09-27"},
            {"id": "c", "starts_at": None, "description": "rien"},
        ]
        groups, stats = plan_backfill(rows)
        self.assertEqual(groups, {("2026-09-26", "2026-09-27"): ["b"]})
        self.assertEqual(stats["déjà renseigné"], 1)
        self.assertEqual(stats["sans date (reste NULL)"], 1)


class ExpiryTests(unittest.TestCase):
    def test_end_prefers_ends_at_then_starts_at_and_ignores_deadline(self) -> None:
        self.assertEqual(
            event_end_date({"ends_at": "2026-01-02", "starts_at": "2026-01-01",
                            "deadline": "2030-01-01"}),
            "2026-01-02",
        )
        self.assertEqual(
            event_end_date({"ends_at": None, "starts_at": "2026-01-01", "deadline": "2030-01-01"}),
            "2026-01-01",
        )
        self.assertIsNone(event_end_date({"ends_at": None, "starts_at": None,
                                          "deadline": "2020-01-01"}))


class IngestPayloadTests(unittest.TestCase):
    def test_payload_maps_event_window_and_keeps_deadline_null(self) -> None:
        p = to_payload({
            "title": "X", "company": "Y", "location": "Online", "kind": "hackathon",
            "source": "custom:mlh", "starts_at": "2026-09-26", "ends_at": "2026-09-27",
            "deadline": "",
        })
        self.assertEqual((p["starts_at"], p["ends_at"]), ("2026-09-26", "2026-09-27"))
        self.assertIsNone(p["deadline"])


if __name__ == "__main__":
    unittest.main()
