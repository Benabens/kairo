"""Connecteur D. E. Shaw, contre un extrait enregistré de sa page « Choose your path »."""

from __future__ import annotations

import unittest

import httpx

from sources.boards import deshaw
from sources.boards.core import BoardTarget
from tests.boards_fixtures import load, replay

DESHAW = BoardTarget(provider="deshaw", name="D. E. Shaw", slug="deshaw.com")


def deshaw_site(request: httpx.Request) -> httpx.Response | None:
    """www.deshaw.com tel qu'il répondait le 12/10/2026 : toutes les annonces sont dans les
    données de la page (2 stages sur 12 et 2 postes sur 89 gardés à l'enregistrement)."""
    if request.url.host != "www.deshaw.com":
        return None
    if request.url.path == "/careers/choose-your-path":
        return httpx.Response(200, text=load("deshaw/choose_your_path.html"))
    return None


class DEShawListingTests(unittest.TestCase):
    def test_stages_et_postes_en_une_requete(self) -> None:
        http, seen = replay(deshaw_site)
        by_id = {stub.id: stub for stub in deshaw.listing(http, DESHAW)}

        self.assertEqual(set(by_id), {"5890", "5922", "6012", "2636"})
        self.assertEqual(len(seen), 1)

    def test_un_stage_est_range_chez_les_etudiants_par_le_site(self) -> None:
        """« Industry Placement Year » n'a rien d'un titre de stage : c'est la liste
        `internships` du site qui le dit."""
        http, _ = replay(deshaw_site)
        by_id = {stub.id: stub for stub in deshaw.listing(http, DESHAW)}

        placement = by_id["5922"]
        self.assertEqual(placement.title, "Systems Administrator Industry Placement Year (London)")
        self.assertTrue(placement.student)
        self.assertIsNone(by_id["6012"].student)  # « Receptionist (Singapore) » : le titre décide

    def test_adresse_publique_et_lieu(self) -> None:
        http, _ = replay(deshaw_site)
        intern = next(s for s in deshaw.listing(http, DESHAW) if s.id == "5890")

        self.assertEqual(intern.title, "Quantitative Analyst Intern (New York) – Summer 2027")
        self.assertEqual(intern.location, "New York")
        # L'adresse des liens de la page : le `jobUrl` des données, en minuscules.
        self.assertEqual(
            intern.url,
            "https://www.deshaw.com/careers/quantitative-analyst-intern-new-york-summer-2027-5890",
        )

    def test_page_sans_donnees_d_annonces(self) -> None:
        """Une page refaite ne rend pas « zéro annonce » en silence : le board échoue."""

        def empty(request: httpx.Request) -> httpx.Response | None:
            return httpx.Response(200, text="<html><body>Careers</body></html>")

        http, _ = replay(empty)
        with self.assertRaises(ValueError):
            deshaw.listing(http, DESHAW)


class DEShawDetailTests(unittest.TestCase):
    def test_annonce_complete_sans_autre_requete(self) -> None:
        http, seen = replay(deshaw_site)
        stub = next(s for s in deshaw.listing(http, DESHAW) if s.id == "5890")
        before = len(seen)
        offer = deshaw.detail(http, DESHAW, stub)

        self.assertEqual(offer.company, "D. E. Shaw")
        self.assertEqual(offer.location, "New York")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.source, "ats:deshaw:deshaw.com")
        # Présentation, missions et profil recherché : les trois blocs de l'annonce.
        self.assertIn("seeks talented individuals", offer.description)
        self.assertIn("Work on a research project", offer.description)
        self.assertIn("An impressive record of academic achievement", offer.description)
        self.assertNotIn("<li", offer.description)
        self.assertNotIn("&nbsp;", offer.description)
        self.assertNotIn("None", offer.description)
        self.assertEqual(len(seen), before)

    def test_detection_et_identifiant(self) -> None:
        self.assertEqual(
            deshaw.detect("https://www.deshaw.com/careers/choose-your-path", ""),
            {"slug": "deshaw.com", "params": {}},
        )
        self.assertIsNone(deshaw.detect("https://www.notdeshaw.com/careers", ""))
        self.assertEqual(
            deshaw.posting_id(
                "https://www.deshaw.com/careers/quantitative-analyst-intern-new-york-summer-2027-5890"
            ),
            "5890",
        )
        self.assertIsNone(deshaw.posting_id("https://www.deshaw.com/careers/choose-your-path"))
        self.assertIsNone(deshaw.posting_id("https://example.com/careers/analyst-5890"))
