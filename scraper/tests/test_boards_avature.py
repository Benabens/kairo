"""Connecteur Avature, contre des extraits réels du site carrière de Two Sigma."""

from __future__ import annotations

import unittest

import httpx

from sources.boards import avature
from sources.boards.core import BoardTarget
from tests.boards_fixtures import load, replay

TWO_SIGMA = BoardTarget(
    provider="avature",
    name="Two Sigma",
    slug="careers.twosigma.com",
    params={"host": "careers.twosigma.com", "listing_path": "/careers/OpenRoles"},
)
EMPTY_PAGE = '<html><body><div class="results__panel"></div></body></html>'


def two_sigma(request: httpx.Request) -> httpx.Response | None:
    if request.url.host != "careers.twosigma.com":
        return None
    path = request.url.path.rstrip("/")
    if path == "/careers/OpenRoles":
        offset = request.url.params.get("jobOffset", "0")
        if offset in ("0", "10"):
            return httpx.Response(200, text=load(f"avature/twosigma_openroles_offset{offset}.html"))
        return httpx.Response(200, text=EMPTY_PAGE)
    if path.endswith("/14096"):
        return httpx.Response(200, text=load("avature/twosigma_jobdetail_14096.html"))
    return None


class AvatureListingTests(unittest.TestCase):
    def test_toutes_les_pages_jusqu_a_la_page_vide(self) -> None:
        http, seen = replay(two_sigma)
        stubs = avature.listing(http, TWO_SIGMA)

        self.assertEqual([stub.id for stub in stubs], ["14291", "13671", "14096", "14102",
                                                      "14272", "13831"])
        self.assertEqual([r.url.params.get("jobOffset") for r in seen], ["0", "10", "20"])

    def test_le_niveau_dit_par_le_site(self) -> None:
        """« Internship » et « Early Careers » : étudiants ; « Experienced » : non."""
        http, _ = replay(two_sigma)
        by_id = {stub.id: stub for stub in avature.listing(http, TWO_SIGMA)}

        intern = by_id["14096"]
        self.assertEqual(intern.title, "AI Research Scientist - Intern [2027 Summer]")
        self.assertEqual(intern.location, "United States - NY New York")
        self.assertTrue(intern.student)
        self.assertTrue(by_id["13671"].student)  # « Campus Full-Time », niveau Early Careers
        self.assertFalse(by_id["14291"].student)  # « AI Fluency: Program Manager », Experienced
        self.assertEqual(
            intern.url,
            "https://careers.twosigma.com/careers/JobDetail/New-York-New-York-United-States"
            "-AI-Research-Scientist-Intern-2027-Summer/14096",
        )


class AvatureDetailTests(unittest.TestCase):
    def test_le_texte_de_l_annonce(self) -> None:
        http, _ = replay(two_sigma)
        stub = next(s for s in avature.listing(http, TWO_SIGMA) if s.id == "14096")
        offer = avature.detail(http, TWO_SIGMA, stub)

        self.assertEqual(offer.title, "AI Research Scientist - Intern [2027 Summer]")
        self.assertEqual(offer.company, "Two Sigma")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.source, "ats:avature:careers.twosigma.com")
        self.assertIsNone(offer.posted_at)  # le site ne la donne pas : jamais inventée
        self.assertTrue(offer.description.startswith("Two Sigma is a financial sciences company"))
        self.assertIn("You will take on the following responsibilities", offer.description)
        # Ni les champs à libellé de la page, ni son balisage.
        self.assertNotIn("Experience Level", offer.description)
        self.assertNotIn("<div", offer.description)

    def test_detection_et_identifiant(self) -> None:
        page = load("avature/twosigma_openroles_offset0.html")
        self.assertEqual(
            avature.detect("https://careers.twosigma.com/careers/OpenRoles/", page),
            {"slug": "careers.twosigma.com",
             "params": {"host": "careers.twosigma.com", "listing_path": "/careers/OpenRoles"}},
        )
        self.assertIsNone(avature.detect("https://example.com/careers", "<html>jobs</html>"))
        self.assertEqual(
            avature.posting_id(
                "https://careers.twosigma.com/careers/JobDetail/New-York-AI-Research-Scientist/14096"
            ),
            "14096",
        )
        self.assertIsNone(avature.posting_id("https://careers.twosigma.com/careers/OpenRoles"))


if __name__ == "__main__":
    unittest.main()
