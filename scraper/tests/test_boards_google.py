"""Connecteur Google Careers, contre un extrait enregistré de sa page de résultats."""

from __future__ import annotations

import unittest

import httpx

from sources.boards import google
from sources.boards.core import BoardTarget
from sources.boards.http import Blocked
from tests.boards_fixtures import load, replay

GOOGLE = BoardTarget(provider="google", name="Google", slug="google.com/careers")
_RESULTS = "/about/careers/applications/jobs/results"
_MBA = (
    "https://www.google.com/about/careers/applications/jobs/results/"
    "121103710599160518-mba-intern-summer-2027"
)


def google_careers(request: httpx.Request) -> httpx.Response | None:
    """La première page des stages, triés par date, telle que Google la servait le
    12/10/2026 (2 annonces gardées sur 20 ; le site en comptait 76)."""
    if request.url.host != "www.google.com" or request.url.path != _RESULTS:
        return None
    return httpx.Response(200, text=load("google/results_interns.html"))


class GoogleListingTests(unittest.TestCase):
    def test_la_premiere_page_des_stages_et_rien_d_autre(self) -> None:
        """Le robots.txt de Google interdit les pages suivantes (`…results?*&page=`) : on lit
        la première, triée par date — les annonces les plus récentes — et on s'arrête."""
        http, seen = replay(google_careers)
        stubs = google.listing(http, GOOGLE)

        self.assertEqual({stub.id for stub in stubs}, {"121103710599160518", "75665705386549958"})
        self.assertEqual(len(seen), 1)
        params = dict(seen[0].url.params)
        self.assertEqual(params, {"target_level": "INTERN_AND_APPRENTICE", "sort_by": "date"})

    def test_sous_le_vrai_robots_txt_de_google(self) -> None:
        """Les règles réelles du site : la première page des résultats est permise, toute page
        suivante interdite. Le client refuse la seconde ; le connecteur ne la demande pas."""
        http, seen = replay(google_careers, robots=load("google/robots.txt"))
        self.assertEqual(len(google.listing(http, GOOGLE)), 2)
        self.assertEqual(len(seen), 1)

        for params in ({"page": 2}, {"target_level": "INTERN_AND_APPRENTICE", "page": 2}):
            with self.assertRaises(Blocked) as refused:
                http.get(f"https://www.google.com{_RESULTS}", params=params)
            self.assertEqual(refused.exception.kind, "robots")

    def test_titre_lieux_adresse_et_date(self) -> None:
        http, _ = replay(google_careers)
        by_id = {stub.id: stub for stub in google.listing(http, GOOGLE)}
        mba = by_id["121103710599160518"]

        self.assertEqual(mba.title, "MBA Intern, Summer 2027")
        self.assertTrue(mba.student)  # le niveau « Intern & Apprentice » du site
        self.assertEqual(mba.location, "Mountain View, CA, USA")
        self.assertEqual(mba.url, _MBA)  # l'adresse de l'annonce, sans les filtres de la recherche
        self.assertEqual(mba.posted_at, "2026-10-12")
        self.assertEqual(by_id["75665705386549958"].location, "Sunnyvale, CA, USA")

    def test_page_sans_donnees_d_annonces(self) -> None:
        def bare(request: httpx.Request) -> httpx.Response | None:
            return httpx.Response(200, text="<html><body>Careers</body></html>")

        http, _ = replay(bare)
        with self.assertRaises(ValueError):
            google.listing(http, GOOGLE)


class GoogleDetailTests(unittest.TestCase):
    def test_annonce_complete_sans_autre_requete(self) -> None:
        http, seen = replay(google_careers)
        stub = next(s for s in google.listing(http, GOOGLE) if s.id == "75665705386549958")
        offer = google.detail(http, GOOGLE, stub)

        self.assertEqual(offer.title, "Forward Deployed Engineering Intern, BS/MS, Summer 2027")
        self.assertEqual(offer.company, "Google")
        self.assertEqual(offer.location, "Sunnyvale, CA, USA")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.source, "ats:google:google.com/careers")
        # Présentation, missions, qualifications : les trois blocs de l'annonce.
        self.assertIn("Minimum qualifications", offer.description)
        self.assertIn("New York, NY, USA", offer.description)  # l'autre lieu du poste
        self.assertNotIn("<li>", offer.description)
        self.assertGreater(len(offer.description), 1500)
        self.assertEqual(len(seen), 1)

    def test_detection_et_identifiant(self) -> None:
        self.assertEqual(
            google.detect("https://www.google.com/about/careers/applications/jobs/results", ""),
            {"slug": "google.com/careers", "params": {}},
        )
        self.assertIsNone(google.detect("https://www.google.com/maps", ""))
        self.assertEqual(
            google.posting_id(f"{_MBA}?target_level=INTERN_AND_APPRENTICE&sort_by=date"),
            "121103710599160518",
        )
        self.assertEqual(
            google.posting_id("https://careers.google.com/jobs/results/121103710599160518/"),
            "121103710599160518",
        )
        self.assertIsNone(
            google.posting_id("https://www.google.com/about/careers/applications/jobs/results")
        )
        self.assertIsNone(google.posting_id("https://example.com/jobs/results/121103710599160518"))
