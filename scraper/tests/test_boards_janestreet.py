"""Connecteur du site de Jane Street (`/jobs/main.json`), contre un extrait enregistré."""

from __future__ import annotations

import unittest

import httpx

from sources.boards import janestreet
from sources.boards.core import BoardTarget, collect, is_student
from tests.boards_fixtures import load_json, replay

JANE_STREET = BoardTarget(provider="janestreet", name="Jane Street", slug="open-roles")


def site(request: httpx.Request) -> httpx.Response | None:
    if request.url.host == "www.janestreet.com" and request.url.path == "/jobs/main.json":
        return httpx.Response(200, json=load_json("janestreet/main.json"))
    return None


class JaneStreetTests(unittest.TestCase):
    def test_trois_annonces_homonymes_restent_trois_offres(self) -> None:
        """« Cybersecurity Engineer » à New York existe en stage, premier poste et poste
        confirmé : le type entre dans le titre, sinon elles se confondent (bug du 01/10)."""
        http, _ = replay(site)
        nyc = [
            stub for stub in janestreet.listing(http, JANE_STREET)
            if stub.location == "New York, New York, United States"
            and stub.title.startswith("Cybersecurity Engineer")
        ]
        self.assertEqual(sorted(stub.title for stub in nyc), [
            "Cybersecurity Engineer",
            "Cybersecurity Engineer (New Grad)",
            "Cybersecurity Engineer (Summer Internship)",
        ])
        self.assertEqual(len({stub.url for stub in nyc}), 3)

    def test_le_site_dit_qui_est_etudiant(self) -> None:
        http, _ = replay(site)
        by_title = {
            (stub.title, stub.location): stub for stub in janestreet.listing(http, JANE_STREET)
        }
        new_york = "New York, New York, United States"
        self.assertTrue(by_title[("Cybersecurity Engineer (New Grad)", new_york)].student)
        self.assertFalse(by_title[("Cybersecurity Engineer", new_york)].student)
        self.assertFalse(by_title[("Accounting Coordinator", new_york)].student)

    def test_annonce_complete_sans_autre_requete(self) -> None:
        http, seen = replay(site)
        stub = next(
            s for s in janestreet.listing(http, JANE_STREET)
            if s.id == "8632723002"
        )
        offer = janestreet.detail(http, JANE_STREET, stub)

        self.assertEqual(offer.title, "Cybersecurity Engineer (Summer Internship)")
        self.assertEqual(offer.company, "Jane Street")
        self.assertEqual(offer.kind, "internship")
        self.assertEqual(offer.source, "ats:janestreet:open-roles")
        # La même adresse que celle que l'API Greenhouse du board rendait : l'offre déjà
        # au catalogue est mise à jour, pas doublée.
        self.assertEqual(
            offer.url, "https://www.janestreet.com/join-jane-street/apply/8632723002?gh_jid=8632723002"
        )
        self.assertGreater(len(offer.description), 1000)
        self.assertNotIn("<p>", offer.description)
        self.assertEqual(len(seen), 1)  # tout est dans main.json

    def test_collecte_des_seules_offres_etudiantes(self) -> None:
        http, _ = replay(site)
        offers = collect(janestreet, http, JANE_STREET, wanted=is_student, errors=[])
        self.assertEqual(len(offers), 6)  # 4 stages + 2 premiers postes, sur 9 annonces
        self.assertEqual({o.kind for o in offers}, {"internship", "job"})

    def test_detection_et_identifiant(self) -> None:
        self.assertEqual(
            janestreet.detect("https://www.janestreet.com/join-jane-street/open-roles/", ""),
            {"slug": "open-roles", "params": {}},
        )
        self.assertIsNone(janestreet.detect("https://example.com/janestreet", ""))
        self.assertIsNone(janestreet.detect("https://notjanestreet.com/join-jane-street/", ""))
        for url in (
            "https://www.janestreet.com/join-jane-street/position/8632723002/",
            "https://www.janestreet.com/join-jane-street/apply/8632723002?gh_jid=8632723002",
        ):
            self.assertEqual(janestreet.posting_id(url), "8632723002")


if __name__ == "__main__":
    unittest.main()
