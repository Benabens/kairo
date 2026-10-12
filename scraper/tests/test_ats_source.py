from __future__ import annotations

import unittest

import httpx

from sources.ats import ATSBoardsSource, BoardTarget, _iso_date, _plain_text


class ATSBoardsSourceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.source = ATSBoardsSource(
            {
                "ats": {
                    "include_title_terms": [
                        "intern",
                        "new grad",
                        "machine learning",
                        "security engineer",
                        "quantitative researcher",
                    ],
                    "boards": [],
                }
            }
        )

    def test_title_filter_respects_word_boundaries(self) -> None:
        self.assertTrue(self.source._matches("Machine Learning Intern"))
        self.assertTrue(self.source._matches("New-Grad Software Engineer"))
        self.assertTrue(self.source._matches("Product Security Engineer"))
        self.assertTrue(self.source._matches("Quantitative Researcher"))
        self.assertFalse(self.source._matches("International Sales Director"))

    def test_a_student_title_is_kept_even_off_the_configured_terms(self) -> None:
        """Les titres étudiants réels des boards (Point72, JPMorgan…) ne contiennent pas
        toujours « intern » ou « graduate » : ils ne dépendent pas de la liste configurée."""
        for title in (
            "2027 Point72 Academy Investment Analyst Program",
            "Off-Cycle Trading Placement",
            "2027 Summer Analyst, Global Markets",
            "Trainee Trader",
        ):
            self.assertTrue(self.source._matches(title), title)
        # Ceux qui recrutent les étudiants ne sont pas des étudiants.
        self.assertFalse(self.source._matches("Campus Recruiter"))
        self.assertFalse(self.source._matches("Finance Director"))

    def test_a_title_has_the_same_kind_on_every_platform(self) -> None:
        self.assertEqual(ATSBoardsSource._kind("2027 Summer Analyst, Global Markets"), "internship")
        self.assertEqual(ATSBoardsSource._kind("Spring Insights: Trading"), "program")
        self.assertEqual(ATSBoardsSource._kind("Software Engineer", "Intern"), "internship")
        self.assertEqual(ATSBoardsSource._kind("Graduate Software Engineer"), "job")

    def test_text_and_date_normalization(self) -> None:
        self.assertEqual(_plain_text("<p>Hello&nbsp;<strong>world</strong></p>"), "Hello world")
        self.assertEqual(_iso_date("2026-07-22T14:00:00Z"), "2026-07-22")
        self.assertEqual(_iso_date(1_784_678_400_000), "2026-07-22")

    def test_greenhouse_mapping(self) -> None:
        payload = {
            "jobs": [
                {
                    "id": 1,
                    "title": "Machine Learning Intern",
                    "location": {"name": "Singapore"},
                    "absolute_url": "https://boards.greenhouse.io/acme/jobs/1",
                    "content": "<p>Build useful models.</p>",
                },
                {"id": 2, "title": "Finance Director"},
            ]
        }
        client = httpx.Client(
            transport=httpx.MockTransport(lambda request: httpx.Response(200, json=payload))
        )
        try:
            items = self.source._fetch_greenhouse(
                client, BoardTarget("greenhouse", "Acme", "acme")
            )
        finally:
            client.close()

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0].company, "Acme")
        self.assertEqual(items[0].location, "Singapore")
        self.assertEqual(items[0].description, "Build useful models.")
        self.assertEqual(items[0].kind, "internship")
        self.assertEqual(items[0].source, "ats:greenhouse:acme")

    def test_lever_mapping(self) -> None:
        payload = [
            {
                "id": "lever-1",
                "text": "New Grad Software Engineer",
                "categories": {"location": "London", "commitment": "Full-time"},
                "allLocations": ["London", "Remote"],
                "workplaceType": "hybrid",
                "hostedUrl": "https://jobs.lever.co/acme/lever-1",
                "descriptionPlain": "Build the product.",
                "createdAt": 1_784_678_400_000,
                "salaryRange": {"min": 70000, "max": 90000, "currency": "GBP"},
            }
        ]
        client = httpx.Client(
            transport=httpx.MockTransport(lambda request: httpx.Response(200, json=payload))
        )
        try:
            items = self.source._fetch_lever(client, BoardTarget("lever", "Acme", "acme"))
        finally:
            client.close()

        self.assertEqual(len(items), 1)
        self.assertTrue(items[0].remote)
        self.assertEqual(items[0].posted_at, "2026-07-22")
        self.assertEqual(items[0].salary_min, 70000)
        self.assertEqual(items[0].currency, "GBP")

    def test_ashby_mapping(self) -> None:
        payload = {
            "jobs": [
                {
                    "id": "ashby-1",
                    "title": "Research Intern, AI",
                    "location": "Tel Aviv",
                    "workplaceType": "OnSite",
                    "employmentType": "Intern",
                    "descriptionPlain": "Research reliable systems.",
                    "publishedAt": "2026-07-21T09:00:00Z",
                    "jobUrl": "https://jobs.ashbyhq.com/acme/ashby-1",
                    "isListed": True,
                }
            ]
        }
        client = httpx.Client(
            transport=httpx.MockTransport(lambda request: httpx.Response(200, json=payload))
        )
        try:
            items = self.source._fetch_ashby(client, BoardTarget("ashby", "Acme", "acme"))
        finally:
            client.close()

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0].location, "Tel Aviv")
        self.assertEqual(items[0].posted_at, "2026-07-21")
        self.assertEqual(items[0].kind, "internship")

    def test_smartrecruiters_mapping(self) -> None:
        summary = {
            "totalFound": 1,
            "content": [
                {
                    "id": "sr-1",
                    "name": "Machine Learning Intern",
                    "releasedDate": "2026-07-20T08:00:00Z",
                    "location": {"fullLocation": "Hong Kong", "remote": False},
                }
            ],
        }
        detail = {
            "id": "sr-1",
            "name": "Machine Learning Intern",
            "company": {"name": "Acme"},
            "location": {"fullLocation": "Hong Kong", "remote": False},
            "postingUrl": "https://jobs.smartrecruiters.com/Acme/sr-1",
            "releasedDate": "2026-07-20T08:00:00Z",
            "typeOfEmployment": {"label": "Intern"},
            "jobAd": {
                "sections": {
                    "jobDescription": {"text": "<p>Train useful models.</p>"},
                    "qualifications": {"text": "<p>Python.</p>"},
                }
            },
        }

        def handler(request: httpx.Request) -> httpx.Response:
            payload = detail if request.url.path.endswith("/sr-1") else summary
            return httpx.Response(200, json=payload)

        client = httpx.Client(transport=httpx.MockTransport(handler))
        try:
            items = self.source._fetch_smartrecruiters(
                client, BoardTarget("smartrecruiters", "Acme", "Acme")
            )
        finally:
            client.close()

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0].location, "Hong Kong")
        self.assertEqual(items[0].description, "Train useful models.\nPython.")
        self.assertEqual(items[0].posted_at, "2026-07-20")


if __name__ == "__main__":
    unittest.main()
