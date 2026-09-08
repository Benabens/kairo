from __future__ import annotations

import unittest
from datetime import date
from unittest.mock import patch

import httpx

from jsearch_report import evaluate
from run import dedupe_with_increment
from sources.base import RawOpportunity
from sources.jsearch import JSearchSource


def _config() -> dict:
    return {
        "jsearch": {
            "enabled": True,
            "max_queries_per_run": 6,
            "terms": ["machine learning intern", "security engineer new grad"],
            "markets": [
                {"name": "USA", "query_location": "United States", "country": "us"},
                {"name": "UK", "query_location": "United Kingdom", "country": "gb"},
                {"name": "Israel", "query_location": "Israel", "country": "il"},
            ],
        }
    }


class JSearchSourceTests(unittest.TestCase):
    def test_weekly_report_keeps_source_at_ten_percent_lift(self) -> None:
        metrics = [{
            "base_kept": 100,
            "unique_increment": 10,
            "raw": 20,
            "queries": 6,
            "base_dated": 80,
            "base_fresh_3d": 40,
            "unique_dated": 8,
            "unique_fresh_3d": 4,
        }] * 7
        report = evaluate(metrics)
        self.assertEqual(report["decision"], "garder JSearch")
        self.assertEqual(report["lift_pct"], 10.0)

    def test_weekly_report_rejects_low_lift_without_freshness_gain(self) -> None:
        metrics = [{
            "base_kept": 100,
            "unique_increment": 2,
            "raw": 20,
            "queries": 6,
            "base_dated": 80,
            "base_fresh_3d": 40,
            "unique_dated": 2,
            "unique_fresh_3d": 1,
        }] * 7
        self.assertEqual(evaluate(metrics)["decision"], "ne pas payer JSearch")

    def test_increment_measures_only_net_new_opportunities(self) -> None:
        def opportunity(title: str, source: str, url: str) -> RawOpportunity:
            return RawOpportunity(
                title=title,
                company="Acme",
                location="Paris",
                remote=False,
                url=url,
                description=None,
                salary_min=None,
                salary_max=None,
                currency=None,
                source=source,
                posted_at=None,
                kind="job",
            )

        base = opportunity("Software Engineer", "indeed", "https://example.test/1")
        duplicate = opportunity(
            "Software Engineer", "jsearch:linkedin", "https://example.test/other"
        )
        unique = opportunity("Security Engineer", "jsearch:google", "https://example.test/2")

        deduped, removed, metrics = dedupe_with_increment(
            [base, duplicate, unique], "jsearch:", today=date(2026, 7, 23)
        )

        self.assertEqual(len(deduped), 2)
        self.assertEqual(removed, 1)
        self.assertEqual(metrics["raw"], 2)
        self.assertEqual(metrics["unique_increment"], 1)
        self.assertEqual(metrics["lift_pct"], 100.0)

    def test_no_key_disables_source_without_incident(self) -> None:
        with patch.dict("os.environ", {}, clear=True):
            source = JSearchSource(_config(), today=date(2026, 7, 20))
            self.assertEqual(source.fetch(), [])
        self.assertEqual(source.stats["status"], "no_key")
        self.assertEqual(source.errors, [])

    def test_market_rotates_by_weekday(self) -> None:
        with patch.dict("os.environ", {}, clear=True):
            monday = JSearchSource(_config(), today=date(2026, 7, 20))
            tuesday = JSearchSource(_config(), today=date(2026, 7, 21))
        self.assertEqual(monday._market_for_today()["name"], "USA")
        self.assertEqual(tuesday._market_for_today()["name"], "UK")

    def test_maps_search_response_to_common_contract(self) -> None:
        payload = {
            "status": "OK",
            "data": [{
                "job_title": "Cybersecurity Intern",
                "employer_name": "Acme Security",
                "job_city": "Tel Aviv",
                "job_country": "Israel",
                "job_is_remote": True,
                "job_apply_link": "https://example.test/apply/1",
                "job_description": "Cloud security research.",
                "job_min_salary": 50000,
                "job_max_salary": 70000,
                "job_salary_currency": "USD",
                "job_publisher": "LinkedIn",
                "job_posted_at_datetime_utc": "2026-07-20T08:00:00Z",
                "job_employment_type": "INTERN",
            }],
        }

        def handler(request: httpx.Request) -> httpx.Response:
            self.assertEqual(request.url.path, "/search")
            self.assertEqual(request.url.params["country"], "il")
            return httpx.Response(200, json=payload)

        source = JSearchSource(_config(), today=date(2026, 7, 22))
        with httpx.Client(
            base_url="https://jsearch.p.rapidapi.com",
            transport=httpx.MockTransport(handler),
        ) as client:
            rows = source._fetch_query(client, "cybersecurity intern in Israel", "il")

        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual(row.kind, "internship")
        self.assertEqual(row.location, "Tel Aviv, Israel")
        self.assertEqual(row.source, "jsearch:linkedin")
        self.assertEqual(row.posted_at, "2026-07-20")
        self.assertEqual(row.salary_min, 50000)


if __name__ == "__main__":
    unittest.main()
