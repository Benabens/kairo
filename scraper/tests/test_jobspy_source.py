from __future__ import annotations

import threading
import time
import unittest
from unittest.mock import patch

import pandas as pd

from sources.jobspy_source import JobSpySource


class JobSpySourceTests(unittest.TestCase):
    def test_parallelism_is_bounded_and_results_stay_complete(self) -> None:
        active = 0
        peak = 0
        lock = threading.Lock()

        def fake_scrape_jobs(**kwargs) -> pd.DataFrame:
            nonlocal active, peak
            with lock:
                active += 1
                peak = max(peak, active)
            time.sleep(0.03)
            with lock:
                active -= 1
            return pd.DataFrame([{
                "title": kwargs["search_term"],
                "company": "Acme",
                "location": kwargs["location"],
                "job_url": f"https://example.test/{kwargs['search_term']}/{kwargs['location']}",
                "site": "indeed",
            }])

        source = JobSpySource({
            "sites": ["indeed"],
            "queries": [
                {"term": "software engineer", "kind": "job"},
                {"term": "security engineer", "kind": "job"},
            ],
            "locations": [
                {"location": "Paris", "country_indeed": "france"},
                {"location": "London", "country_indeed": "uk"},
            ],
            "delay_seconds": 0,
            "jobspy_max_workers": 2,
        })

        with patch("sources.jobspy_source.scrape_jobs", side_effect=fake_scrape_jobs):
            rows = source.fetch()

        self.assertEqual(len(rows), 4)
        self.assertEqual(peak, 2)
        self.assertLessEqual(peak, source.max_workers)
        self.assertEqual(source.errors, [])


if __name__ == "__main__":
    unittest.main()
