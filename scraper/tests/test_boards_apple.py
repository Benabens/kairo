"""Connecteur Apple, contre des extraits enregistrés de jobs.apple.com."""

from __future__ import annotations

import unittest

import httpx

from sources.boards import apple
from sources.boards.core import BoardTarget
from tests.boards_fixtures import load, replay

APPLE = BoardTarget(provider="apple", name="Apple", slug="jobs.apple.com")
_MODEM = (
    "https://jobs.apple.com/en-us/details/200688136/"
    "internship-modem-functional-test-wireless-technologies-ecosystems"
)


def jobs_apple(request: httpx.Request) -> httpx.Response | None:
    """jobs.apple.com tel qu'il répondait le 12/10/2026 : deux pages de la recherche
    « Students: Internships » (5 résultats gardés) et la page d'une annonce. Le site
    comptait 99 stages ; le total annoncé est ramené à ce qui est rejoué (deux pages)."""
    if request.url.host != "jobs.apple.com":
        return None
    if request.url.path == "/en-us/search":
        page = request.url.params.get("page", "1")
        if page not in ("1", "2"):
            return None
        body = load(f"apple/search_interns_page{page}.html")
        announced, replayed = '\\"totalRecords\\": 99', '\\"totalRecords\\": 40'
        assert announced in body
        return httpx.Response(200, text=body.replace(announced, replayed))
    if request.url.path.startswith("/en-us/details/200688136/"):
        return httpx.Response(200, text=load("apple/details_200688136.html"))
    return None


class AppleListingTests(unittest.TestCase):
    def test_les_stages_du_site_page_apres_page(self) -> None:
        http, seen = replay(jobs_apple)
        stubs = apple.listing(http, APPLE)

        self.assertEqual(
            [stub.id for stub in stubs], ["200686080", "200688136", "200682900", "200686345"]
        )
        self.assertTrue(all(stub.student for stub in stubs))  # l'équipe « Students: Internships »
        self.assertEqual(
            [dict(r.url.params) for r in seen],
            [{"team": "internships-STDNT-INTRN"}, {"team": "internships-STDNT-INTRN", "page": "2"}],
        )

    def test_un_poste_ouvert_dans_deux_villes_est_une_annonce(self) -> None:
        http, _ = replay(jobs_apple)
        stub = apple.listing(http, APPLE)[0]

        self.assertEqual(stub.title, "Manufacturing Design Program Manager - Intern")
        self.assertEqual(stub.location, "Shanghai, China")
        self.assertEqual(stub.raw["other_locations"], ["Shenzhen, China"])

    def test_adresse_et_date(self) -> None:
        http, _ = replay(jobs_apple)
        stub = apple.listing(http, APPLE)[1]

        self.assertEqual(stub.url, _MODEM)  # sans le filtre de la recherche
        self.assertEqual(stub.location, "Munich, Germany")
        self.assertEqual(stub.posted_at, "2026-10-12")


class AppleDetailTests(unittest.TestCase):
    def test_annonce_complete(self) -> None:
        http, _ = replay(jobs_apple)
        stub = apple.listing(http, APPLE)[1]
        offer = apple.detail(http, APPLE, stub)

        self.assertEqual(
            offer.title, "Internship - Modem Functional Test - Wireless Technologies & Ecosystems"
        )
        self.assertEqual(offer.company, "Apple")
        self.assertEqual(offer.location, "Munich, Germany")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.source, "ats:apple:jobs.apple.com")
        self.assertEqual(offer.posted_at, "2026-10-12")
        # Résumé, description, qualifications minimales et souhaitées.
        self.assertIn("Join the Wireless Technologies and Ecosystems", offer.description)
        self.assertIn("Antenna selection Verification", offer.description)
        self.assertIn("MS student in Electrical Engineering", offer.description)
        self.assertIn("Keen interest in cellular communications", offer.description)

    def test_page_sans_donnees(self) -> None:
        def bare(request: httpx.Request) -> httpx.Response | None:
            if "/details/" in request.url.path:
                return httpx.Response(200, text="<html><body>Careers at Apple</body></html>")
            return jobs_apple(request)

        http, _ = replay(bare)
        stub = apple.listing(http, APPLE)[1]
        with self.assertRaises(ValueError):
            apple.detail(http, APPLE, stub)

    def test_detection_et_identifiant(self) -> None:
        self.assertEqual(
            apple.detect("https://jobs.apple.com/fr-fr/search?team=internships-STDNT-INTRN", ""),
            {"slug": "jobs.apple.com", "params": {}},
        )
        self.assertIsNone(apple.detect("https://www.apple.com/careers/us/", ""))
        self.assertEqual(apple.posting_id(f"{_MODEM}?team=SFTWR"), "200688136")
        self.assertEqual(
            apple.posting_id("https://jobs.apple.com/fr-fr/details/200688136/stage"), "200688136"
        )
        # L'adresse que le site lie lui-même : le numéro, puis le code du lieu.
        self.assertEqual(
            apple.posting_id("https://jobs.apple.com/en-us/details/200686080-3715/x?team=STDNT"),
            "200686080",
        )
        self.assertIsNone(apple.posting_id("https://jobs.apple.com/en-us/search"))
        self.assertIsNone(apple.posting_id("https://example.com/en-us/details/200688136/x"))
