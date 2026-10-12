"""Connecteur amazon.jobs, contre les réponses enregistrées de sa recherche publique."""

from __future__ import annotations

import unittest

import httpx

from sources.boards import amazon
from sources.boards.core import BoardTarget
from tests.boards_fixtures import load_json, replay

AMAZON = BoardTarget(provider="amazon", name="Amazon", slug="amazon.jobs")


def amazon_jobs(request: httpx.Request) -> httpx.Response | None:
    """amazon.jobs tel qu'il répondait le 12/10/2026 (première page de chaque catégorie)."""
    if request.url.host != "www.amazon.jobs" or request.url.path != "/en/search.json":
        return None
    category = request.url.params["business_category[]"]
    page = load_json(f"amazon/search_{category}_offset0.json")
    if request.url.params.get("offset") != "0":
        page = {**page, "jobs": []}
    return httpx.Response(200, json=page)


class AmazonListingTests(unittest.TestCase):
    def test_les_deux_categories_etudiantes_du_site(self) -> None:
        """« studentprograms » et « university » : ce qu'Amazon range lui-même chez les
        étudiants (579 et 13 annonces le 12/10/2026), pas ses dizaines de milliers de postes."""
        http, seen = replay(amazon_jobs)
        stubs = amazon.listing(http, AMAZON)

        self.assertEqual(len(stubs), 6)  # 4 + 2 annonces enregistrées
        self.assertTrue(all(stub.student for stub in stubs))
        asked = {r.url.params["business_category[]"] for r in seen}
        self.assertEqual(asked, {"studentprograms", "university"})

    def test_adresse_lieu_et_date(self) -> None:
        http, _ = replay(amazon_jobs)
        by_id = {stub.id: stub for stub in amazon.listing(http, AMAZON)}
        intern = by_id["10575291"]

        self.assertEqual(intern.title, "Supply Chain Manager Intern - Summer 2027")
        self.assertEqual(intern.location, "Seattle, Washington, USA")
        self.assertEqual(
            intern.url, "https://www.amazon.jobs/en/jobs/10575291/supply-chain-manager-intern-summer-2027"
        )
        # « October  9, 2026 » : le jour est cadré sur deux caractères.
        self.assertEqual(intern.posted_at, "2026-10-09")
        self.assertEqual(by_id["10575672"].posted_at, "2026-10-12")


class AmazonDetailTests(unittest.TestCase):
    def test_annonce_complete_sans_autre_requete(self) -> None:
        http, seen = replay(amazon_jobs)
        stub = next(s for s in amazon.listing(http, AMAZON) if s.id == "10567732")
        before = len(seen)
        offer = amazon.detail(http, AMAZON, stub)

        self.assertEqual(offer.title, "Apprenti(e) Program Manager FRA")
        self.assertEqual(offer.company, "Amazon")  # pas « Amazon France Logistique SAS »
        self.assertEqual(offer.location, "Clichy, Ile-de-France, FRA")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.source, "ats:amazon:amazon.jobs")
        self.assertGreater(len(offer.description), 2000)
        self.assertNotIn("<br", offer.description)
        self.assertEqual(len(seen), before)

    def test_detection_et_identifiant(self) -> None:
        self.assertEqual(
            amazon.detect("https://www.amazon.jobs/fr/jobs/10567732/apprenti-e", ""),
            {"slug": "amazon.jobs", "params": {}},
        )
        self.assertIsNone(amazon.detect("https://notamazon.jobs/en/jobs/1", ""))
        self.assertEqual(
            amazon.posting_id("https://www.amazon.jobs/fr/jobs/10567732/apprenti-e?cmpid=x"),
            "10567732",
        )
        self.assertIsNone(amazon.posting_id("https://example.com/jobs/10567732"))
        self.assertIsNone(amazon.posting_id("https://notamazon.jobs/en/jobs/10567732"))


if __name__ == "__main__":
    unittest.main()
