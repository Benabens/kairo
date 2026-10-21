"""Connecteur Citadel / Citadel Securities, contre leurs sitemaps carrières enregistrés le
20/10/2026 (réduits à dix-huit annonces).

Règle de Ben du 21/10 (`tos_restricted`) : leurs conditions interdisent le robot, mais le
sitemap répond sans défi — on le lit, une fois par jour. Les pages d'annonce servent un défi
anti-robot : elles ne sont JAMAIS demandées. Titre et région se lisent dans l'adresse ; le
texte et les villes viendront du navigateur de la personne (capture), pas du robot.

Titres officiels relevés le 21/10 sur les pages (lecture ponctuelle hors du robot) : ils
servent de témoins à la reconstruction depuis l'adresse.
"""

from __future__ import annotations

import unittest

import httpx

from sources.boards import citadel, posting_id_of
from sources.boards.core import BoardTarget
from tests.boards_fixtures import load, replay

CITADEL = BoardTarget(
    provider="citadel", name="Citadel", slug="www.citadel.com",
    params={"host": "www.citadel.com"}, tos_restricted=True, owner_only=True,
)
SECURITIES = BoardTarget(
    provider="citadel", name="Citadel Securities", slug="www.citadelsecurities.com",
    params={"host": "www.citadelsecurities.com"}, tos_restricted=True, owner_only=True,
)
ROBOTS = "Crawl-delay: 10\nUser-agent: *\nDisallow: /cdn-cgi/\n"


def sites(request: httpx.Request) -> httpx.Response | None:
    """Les deux sitemaps tels qu'ils répondaient ; toute autre page = le défi Cloudflare."""
    files = {
        "www.citadel.com": "citadel/citadel_career_sitemap.xml",
        "www.citadelsecurities.com": "citadel/citadelsecurities_career_sitemap.xml",
    }
    if request.url.host not in files:
        return None
    if request.url.path == "/career-sitemap.xml":
        return httpx.Response(200, text=load(files[request.url.host]),
                              headers={"content-type": "text/xml; charset=UTF-8"})
    return httpx.Response(403, text="<html><title>Just a moment...</title>cf-chl</html>",
                          headers={"content-type": "text/html"})


def listed(target: BoardTarget) -> dict[str, object]:
    http, seen = replay(sites, robots=ROBOTS)
    stubs = citadel.listing(http, target)
    assert [r.url.path for r in seen] == ["/career-sitemap.xml"], seen
    return {stub.id: stub for stub in stubs}


class ListingTests(unittest.TestCase):
    def test_une_requete_par_site_le_sitemap(self) -> None:
        self.assertEqual(len(listed(CITADEL)), 10)
        self.assertEqual(len(listed(SECURITIES)), 8)

    def test_titres_officiels_reconstruits_depuis_l_adresse(self) -> None:
        stubs = listed(CITADEL) | listed(SECURITIES)
        expected = {
            "operations-analyst-intern-europe": "Operations Analyst – Intern (Europe)",
            "quantitative-research-analyst-intern-bs-ms-europe":
                "Quantitative Research Analyst Intern – BS/MS (Europe)",
            "sector-data-analyst-intern-europe": "Sector Data Analyst – Intern (Europe)",
            "software-engineer-intern-europe": "Software Engineer – Intern (Europe)",
            "quantitative-trading-intern-europe": "Quantitative Trading – Intern (Europe)",
            "rates-trading-intern-europe": "Rates Trading – Intern (Europe)",
            "quantitative-research-analyst-intern-us":
                "Quantitative Research Analyst – Intern (US)",
            "quantitative-research-analyst-university-graduate-us":
                "Quantitative Research Analyst – University Graduate (US)",
            "machine-learning-researcher-phd-intern-us":
                "Machine Learning Researcher – PhD Intern (US)",
        }
        for slug, title in expected.items():
            self.assertEqual(stubs[slug].title, title, slug)
        # L'adresse perd la ponctuation : « Investment & Trading » se lit sans « & ».
        self.assertEqual(stubs["investment-trading-intern-europe"].title,
                         "Investment Trading – Intern (Europe)")
        self.assertEqual(stubs["fpga-engineer-intern-us"].title, "FPGA Engineer – Intern (US)")
        self.assertEqual(stubs["human-resources-mba-intern-us"].title,
                         "Human Resources – MBA Intern (US)")

    def test_une_annee_n_est_pas_un_suffixe_de_doublon(self) -> None:
        stubs = listed(CITADEL)
        self.assertEqual(
            stubs["equities-citadel-associate-program-summer-internship-2028"].title,
            "Equities Citadel Associate Program Summer Internship 2028",
        )

    def test_deux_annonces_homonymes_restent_deux_annonces(self) -> None:
        stubs = listed(SECURITIES)
        first = stubs["quantitative-research-analyst-intern-bs-ms-europe"]
        second = stubs["quantitative-research-analyst-intern-bs-ms-europe-2"]
        self.assertEqual(first.title, second.title)
        self.assertNotEqual(first.url, second.url)

    def test_la_region_tient_lieu_de_lieu(self) -> None:
        stubs = listed(CITADEL)
        self.assertEqual(stubs["software-engineer-intern-europe"].location, "Europe")
        self.assertEqual(stubs["quantitative-research-analyst-intern-us"].location, "United States")
        self.assertEqual(
            stubs["equities-citadel-associate-program-summer-internship-2028"].location, ""
        )

    def test_aucune_date_inventee(self) -> None:
        # `lastmod` est la date de régénération du sitemap, pas celle de l'annonce.
        self.assertTrue(all(stub.posted_at is None for stub in listed(CITADEL).values()))


class DetailTests(unittest.TestCase):
    def test_le_detail_ne_demande_jamais_la_page_de_l_annonce(self) -> None:
        http, seen = replay(sites, robots=ROBOTS)
        stub = citadel.listing(http, SECURITIES)[0]
        before = len(seen)
        offer = citadel.detail(http, SECURITIES, stub)
        self.assertEqual(len(seen), before)
        self.assertIsNone(offer.description)
        self.assertEqual(offer.source, "ats:citadel:www.citadelsecurities.com")
        self.assertEqual(offer.company, "Citadel Securities")

    def test_un_stage_est_un_stage_un_premier_poste_un_poste(self) -> None:
        http, _ = replay(sites, robots=ROBOTS)
        by_slug = {s.id: s for s in citadel.listing(http, CITADEL)}
        intern = citadel.detail(http, CITADEL, by_slug["software-engineer-intern-europe"])
        grad = citadel.detail(
            http, CITADEL, by_slug["quantitative-research-analyst-university-graduate-us"]
        )
        self.assertEqual((intern.kind, grad.kind), ("internship", "job"))


class CollectorTests(unittest.TestCase):
    def test_le_sitemap_est_la_liste_entiere_du_board(self) -> None:
        """La passe des offres mortes expire une annonce absente d'une liste COMPLÈTE : pour
        Citadel, c'est le seul moyen de savoir qu'une annonce est partie."""
        from sources.ats import ATSBoardsSource

        http, _ = replay(sites, robots=ROBOTS)
        source = ATSBoardsSource({"ats": {}}, targets=[SECURITIES], http=http)
        source.fetch()
        listing = source.listings[SECURITIES.source]
        self.assertTrue(listing.complete)
        self.assertEqual(len(listing.urls), 8)


class AddressTests(unittest.TestCase):
    def test_identifiant_d_annonce(self) -> None:
        url = "https://www.citadelsecurities.com/careers/details/rates-trading-intern-europe/"
        self.assertEqual(citadel.posting_id(url), "rates-trading-intern-europe")
        self.assertEqual(posting_id_of(url, "citadel"), "rates-trading-intern-europe")
        self.assertIsNone(citadel.posting_id("https://www.citadel.com/careers/open-opportunities/"))
        self.assertIsNone(citadel.posting_id("https://example.com/careers/details/x/"))

    def test_reconnaitre_le_site(self) -> None:
        self.assertEqual(
            citadel.detect("https://www.citadelsecurities.com/careers/", ""),
            {"slug": "www.citadelsecurities.com", "params": {"host": "www.citadelsecurities.com"}},
        )
        self.assertIsNone(citadel.detect("https://www.citadelle.example/careers/", ""))


if __name__ == "__main__":
    unittest.main()
