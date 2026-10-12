"""Connecteur Société Générale, contre des extraits enregistrés de son site carrière."""

from __future__ import annotations

import unittest

import httpx

from sources.boards import socgen
from sources.boards.core import BoardTarget
from tests.boards_fixtures import load, replay

SOCGEN = BoardTarget(
    provider="socgen", name="Société Générale", slug="careers.societegenerale.com"
)
_SITE = "https://careers.societegenerale.com"
_STAGE = "/offres-d-emploi/stage-controle-de-gestion-26000H6B-fr"
_VIE = "/en/job-offers/vie-programmer-analyst-pre-trade-applications-26000EPO-en"


def socgen_site(request: httpx.Request) -> httpx.Response | None:
    """careers.societegenerale.com tel qu'il répondait le 12/10/2026 : le sitemap (6 offres
    gardées sur 1 025) et deux pages d'offre réduites à leur bloc JobPosting."""
    if request.url.host != "careers.societegenerale.com":
        return None
    if request.url.path == "/sitemap.xml":
        return httpx.Response(200, text=load("socgen/sitemap.xml"))
    if request.url.path in (_STAGE, _VIE):
        page = request.url.path.rsplit("/", 1)[1]
        return httpx.Response(200, text=load(f"socgen/{page}.html"))
    return None


class SocGenListingTests(unittest.TestCase):
    def test_les_offres_du_sitemap_en_une_requete(self) -> None:
        """Le sitemap porte aussi les pages du site : seules les offres (référence à huit
        caractères et langue en fin d'adresse) sont des annonces."""
        http, seen = replay(socgen_site)
        by_id = {stub.id: stub for stub in socgen.listing(http, SOCGEN)}

        self.assertEqual(set(by_id), {"260002H8", "26000EPO", "26000H6B", "2600032A", "25000CS5"})
        self.assertEqual([r.url.path for r in seen], ["/sitemap.xml"])

    def test_une_offre_publiee_en_deux_langues_est_une_annonce(self) -> None:
        http, _ = replay(socgen_site)
        by_id = {stub.id: stub for stub in socgen.listing(http, SOCGEN)}

        self.assertEqual(
            by_id["2600032A"].url,
            "https://careers.societegenerale.com/en/job-offers/trade-support-analyst-2600032A-en",
        )

    def test_le_nom_de_la_page_tient_lieu_de_titre_pour_trier(self) -> None:
        """Le sitemap ne donne ni titre ni contrat : le nom de la page décide de ce qui est
        lu. « stage » (le contrat, en français) et « VIE » en tête y suffisent."""
        http, _ = replay(socgen_site)
        by_id = {stub.id: stub for stub in socgen.listing(http, SOCGEN)}

        self.assertEqual(by_id["26000H6B"].title, "stage controle de gestion")
        self.assertTrue(by_id["26000H6B"].student)
        self.assertTrue(by_id["25000CS5"].student)  # « assistante chef de projet publicite stage »
        self.assertTrue(by_id["26000EPO"].student)  # « vie programmer analyst… »
        self.assertIsNone(by_id["260002H8"].student)  # « algo developer » : le titre décide


def sitemap_of(*paths: str):
    """Un sitemap fabriqué (cas absents du site le 12/10/2026, mais que rien n'interdit)."""
    body = "".join(f"<url><loc>{_SITE}{path}</loc></url>" for path in paths)

    def route(request: httpx.Request) -> httpx.Response | None:
        if request.url.path != "/sitemap.xml":
            return None
        return httpx.Response(200, text=f"<urlset>{body}</urlset>")

    return route


class SocGenNamesTests(unittest.TestCase):
    def test_une_offre_en_deux_langues_reste_etudiante_si_l_une_des_pages_le_dit(self) -> None:
        """La page anglaise est gardée, mais ce que dit le nom français n'est pas perdu."""
        french = "/offres-d-emploi/stage-analyste-risques-26000ZZZ-fr"
        english = "/en/job-offers/risk-analyst-26000ZZZ-en"
        for order in ((french, english), (english, french)):
            http, _ = replay(sitemap_of(*order))
            (stub,) = socgen.listing(http, SOCGEN)
            self.assertTrue(stub.url.endswith("/en/job-offers/risk-analyst-26000ZZZ-en"))
            self.assertTrue(stub.student, order)

    def test_stage_n_est_un_contrat_qu_en_francais(self) -> None:
        """« early-stage » dans le nom d'une page anglaise n'est pas un stage."""
        http, _ = replay(sitemap_of("/en/job-offers/early-stage-credit-analyst-26000ABC-en"))
        (stub,) = socgen.listing(http, SOCGEN)
        self.assertIsNone(stub.student)

    def test_un_sitemap_en_erreur_ou_sans_offre_n_est_pas_un_board_vide(self) -> None:
        def down(request: httpx.Request) -> httpx.Response | None:
            return httpx.Response(503, text="Service Unavailable")

        for route in (down, sitemap_of("/contact", "/en/jobs/it")):
            http, _ = replay(route)
            with self.assertRaises((httpx.HTTPStatusError, ValueError)):
                socgen.listing(http, SOCGEN)


class SocGenDetailTests(unittest.TestCase):
    def test_un_stage(self) -> None:
        http, _ = replay(socgen_site)
        stub = next(s for s in socgen.listing(http, SOCGEN) if s.id == "26000H6B")
        offer = socgen.detail(http, SOCGEN, stub)

        self.assertEqual(offer.title, "Stage Contrôle de Gestion")  # le vrai titre, accents compris
        self.assertEqual(offer.company, "Société Générale")
        self.assertEqual(offer.location, "France")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.source, "ats:socgen:careers.societegenerale.com")
        self.assertEqual(offer.posted_at, "2026-07-24")
        self.assertEqual(offer.deadline, "2026-11-02")
        self.assertIn("Vos missions au quotidien", offer.description)
        self.assertNotIn("<", offer.description)

    def test_un_vie(self) -> None:
        http, _ = replay(socgen_site)
        stub = next(s for s in socgen.listing(http, SOCGEN) if s.id == "26000EPO")
        offer = socgen.detail(http, SOCGEN, stub)

        self.assertEqual(offer.title, "V.I.E. Programmer Analyst Pre-trade applications")
        self.assertEqual(offer.location, "Montreal, Canada")
        self.assertEqual(offer.kind, "job")  # un V.I.E. est un contrat, pas un stage
        self.assertEqual(offer.posted_at, "2026-09-09")

    def test_page_sans_annonce_lisible(self) -> None:
        def bare(request: httpx.Request) -> httpx.Response | None:
            if request.url.path == _STAGE:
                return httpx.Response(200, text="<html><body>Offre</body></html>")
            return socgen_site(request)

        http, _ = replay(bare)
        stub = next(s for s in socgen.listing(http, SOCGEN) if s.id == "26000H6B")
        with self.assertRaises(ValueError):
            socgen.detail(http, SOCGEN, stub)

    def test_detection_et_identifiant(self) -> None:
        self.assertEqual(
            socgen.detect("https://careers.societegenerale.com/rechercher", ""),
            {"slug": "careers.societegenerale.com", "params": {}},
        )
        self.assertIsNone(socgen.detect("https://careers.example.com/rechercher", ""))
        self.assertEqual(socgen.posting_id(f"{_SITE}{_STAGE}?utm_source=x"), "26000H6B")
        self.assertEqual(socgen.posting_id(f"{_SITE}{_VIE}"), "26000EPO")
        self.assertIsNone(socgen.posting_id(f"{_SITE}/stages"))
        self.assertIsNone(socgen.posting_id(f"https://example.com{_STAGE}"))
