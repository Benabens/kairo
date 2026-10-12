"""Connecteur G-Research, contre des extraits enregistrés de son site (WordPress)."""

from __future__ import annotations

import unittest

import httpx

from sources.boards import gresearch
from sources.boards.core import BoardTarget
from sources.boards.http import Blocked
from tests.boards_fixtures import load, replay

GRESEARCH = BoardTarget(provider="gresearch", name="G-Research", slug="gresearch.com")

_PAGES = {
    "/vacancies/": "gresearch/vacancies.html",
    # Le site annonce une page suivante, qui rend la même liste (constaté le 12/10/2026).
    "/vacancies/page/2/": "gresearch/vacancies_page2.html",
    "/vacancies/hr-placement-year/": "gresearch/hr-placement-year.html",
    "/vacancies/liquidity-program-manager/": "gresearch/liquidity-program-manager.html",
    "/vacancies/graduate-machine-learning-engineer/": (
        "gresearch/graduate-machine-learning-engineer.html"
    ),
}


def gresearch_site(request: httpx.Request) -> httpx.Response | None:
    """www.gresearch.com tel qu'il répondait le 12/10/2026 (4 annonces gardées sur 67)."""
    if request.url.host != "www.gresearch.com" or request.url.path not in _PAGES:
        return None
    return httpx.Response(200, text=load(_PAGES[request.url.path]))


class GResearchListingTests(unittest.TestCase):
    def test_la_liste_et_son_arret(self) -> None:
        """La page suivante ne rend rien de neuf : la lecture s'arrête là, sans doublon."""
        http, seen = replay(gresearch_site)
        stubs = gresearch.listing(http, GRESEARCH)

        self.assertEqual(
            [stub.id for stub in stubs],
            [
                "hr-placement-year",
                "liquidity-program-manager",
                "quant-research-internship",
                "graduate-machine-learning-engineer",
            ],
        )
        self.assertEqual([r.url.path for r in seen], ["/vacancies/", "/vacancies/page/2/"])

    def test_une_page_en_erreur_ou_sans_annonce_n_est_pas_un_board_vide(self) -> None:
        def down(request: httpx.Request) -> httpx.Response | None:
            return httpx.Response(503, text="Service Unavailable")

        def restyled(request: httpx.Request) -> httpx.Response | None:
            return httpx.Response(200, text="<html><body>Vacancies</body></html>")

        for route in (down, restyled):
            http, _ = replay(route)
            with self.assertRaises((httpx.HTTPStatusError, ValueError)):
                gresearch.listing(http, GRESEARCH)

    def test_sous_le_vrai_robots_txt_du_site(self) -> None:
        """`Disallow: /*?` : aucune adresse à paramètres. La liste et les annonces n'en ont
        pas ; le client refuserait une adresse qui en porte."""
        http, seen = replay(gresearch_site, robots=load("gresearch/robots.txt"))
        stubs = gresearch.listing(http, GRESEARCH)
        self.assertEqual(len(stubs), 4)
        self.assertEqual(gresearch.detail(http, GRESEARCH, stubs[0]).title, "HR Placement Year")
        self.assertTrue(all(not r.url.query for r in seen))

        with self.assertRaises(Blocked):
            http.get("https://www.gresearch.com/vacancies/", params={"page": 2})

    def test_titre_lieu_et_adresse(self) -> None:
        http, _ = replay(gresearch_site)
        stub = gresearch.listing(http, GRESEARCH)[0]

        self.assertEqual(stub.title, "HR Placement Year")
        self.assertEqual(stub.location, "London")
        self.assertEqual(stub.url, "https://www.gresearch.com/vacancies/hr-placement-year/")
        self.assertIsNone(stub.student)  # le site ne range pas ses annonces : le titre décide


class GResearchDetailTests(unittest.TestCase):
    def test_annonce_lue_dans_les_donnees_de_la_page(self) -> None:
        http, _ = replay(gresearch_site)
        stub = gresearch.listing(http, GRESEARCH)[0]
        offer = gresearch.detail(http, GRESEARCH, stub)

        self.assertEqual(offer.title, "HR Placement Year")
        self.assertEqual(offer.company, "G-Research")
        self.assertEqual(offer.location, "London")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.source, "ats:gresearch:gresearch.com")
        self.assertEqual(offer.url, "https://www.gresearch.com/vacancies/hr-placement-year/")
        self.assertIn("12-month placement opportunity", offer.description)
        self.assertNotIn("<p>", offer.description)

    def test_la_date_du_site_n_est_pas_une_date_de_publication(self) -> None:
        """Le site recrée ses pages chaque nuit : les deux annonces portent la date de la
        veille à une seconde près (23:05:09 et 23:05:08). Elle n'est pas reprise."""
        http, _ = replay(gresearch_site)
        first, second = gresearch.listing(http, GRESEARCH)[:2]

        self.assertIsNone(gresearch.detail(http, GRESEARCH, first).posted_at)
        self.assertIsNone(gresearch.detail(http, GRESEARCH, second).posted_at)

    def test_bloc_que_le_site_sert_en_json_invalide(self) -> None:
        """Trois annonces sur 45, le 13/10/2026 : la description du bloc porte des guillemets
        non échappés (`<li style="color:black">`). L'annonce est lue quand même."""
        http, _ = replay(gresearch_site)
        stub = next(
            s for s in gresearch.listing(http, GRESEARCH)
            if s.id == "graduate-machine-learning-engineer"
        )
        offer = gresearch.detail(http, GRESEARCH, stub)

        self.assertEqual(offer.title, "Graduate Machine Learning Engineer")
        self.assertEqual(offer.location, "London")
        self.assertIn("The ideal candidate will have the following skills", offer.description)
        self.assertNotIn('style="', offer.description)
        self.assertNotIn('"identifier"', offer.description)  # la description s'arrête à sa fin
        self.assertGreater(len(offer.description), 1500)

    def test_page_sans_annonce_lisible(self) -> None:
        def bare(request: httpx.Request) -> httpx.Response | None:
            if request.url.path == "/vacancies/hr-placement-year/":
                return httpx.Response(200, text="<html><body>Vacancy</body></html>")
            return gresearch_site(request)

        http, _ = replay(bare)
        stub = gresearch.listing(http, GRESEARCH)[0]
        with self.assertRaises(ValueError):
            gresearch.detail(http, GRESEARCH, stub)

    def test_detection_et_identifiant(self) -> None:
        self.assertEqual(
            gresearch.detect("https://www.gresearch.com/vacancies/", ""),
            {"slug": "gresearch.com", "params": {}},
        )
        self.assertIsNone(gresearch.detect("https://www.notgresearch.com/vacancies/", ""))
        self.assertEqual(
            gresearch.posting_id("https://www.gresearch.com/vacancies/hr-placement-year/"),
            "hr-placement-year",
        )
        self.assertIsNone(gresearch.posting_id("https://www.gresearch.com/vacancies/"))
        self.assertIsNone(gresearch.posting_id("https://www.gresearch.com/vacancies/page/2/"))
        self.assertIsNone(gresearch.posting_id("https://example.com/vacancies/hr-placement-year/"))
