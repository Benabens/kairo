"""Ajout d'annonces Greenhouse au catalogue PAR IDENTIFIANT (brief Pinterest du 05/10).

La clé habituelle du catalogue (titre + entreprise + lieu) range deux annonces homonymes
sous une seule offre dont l'URL alterne — le bug Jane Street du 01/10 (stage 8589868002 et
poste 4274814002, tous deux « Software Engineer — London »). Une annonce ajoutée par son
identifiant a sa propre ligne : rien d'autre ne peut la remplacer, pas même la même annonce
vue sur LinkedIn.
"""

from __future__ import annotations

import json
import unittest
from pathlib import Path

from add_postings import posting_row
from dedupe import content_hash

FIXTURES = Path(__file__).parent / "fixtures"


def schema(name: str) -> dict:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


class PostingRowTests(unittest.TestCase):
    def test_two_postings_with_the_same_title_and_place_are_two_offers(self) -> None:
        stage = posting_row(schema("greenhouse_janestreet_8589868002.json"), board="janestreet")
        poste = posting_row(schema("greenhouse_janestreet_4274814002.json"), board="janestreet")
        self.assertEqual((stage["title"], stage["location"]), (poste["title"], poste["location"]))
        self.assertNotEqual(stage["dedupe_hash"], poste["dedupe_hash"])
        self.assertNotEqual(stage["url"], poste["url"])

    def test_the_row_is_the_posting(self) -> None:
        row = posting_row(schema("pinterest/8214745.json"), board="pinterest")
        self.assertEqual(row["title"], "Software Engineering Intern 2027 (Zurich)")
        self.assertEqual((row["company"], row["location"]), ("Pinterest", "Zurich, CH"))
        self.assertEqual(row["source"], "ats:greenhouse:pinterest")
        self.assertEqual(row["url"], "https://www.pinterestcareers.com/jobs/?gh_jid=8214745")
        self.assertEqual((row["kind"], row["space"]), ("internship", "internship"))
        self.assertEqual(row["posted_at"], "2026-10-01")
        self.assertIsNone(row["score"])  # jamais de note inventée : le rattrapage la donnera

    def test_the_same_job_seen_elsewhere_never_takes_its_place(self) -> None:
        row = posting_row(schema("pinterest/8214745.json"), board="pinterest")
        seen_on_linkedin = content_hash(row["title"], row["company"], row["location"])
        self.assertNotEqual(row["dedupe_hash"], seen_on_linkedin)

    def test_adding_it_again_is_the_same_row(self) -> None:
        a = posting_row(schema("pinterest/8214745.json"), board="pinterest")
        b = posting_row(schema("pinterest/8214745.json"), board="pinterest")
        self.assertEqual(a["dedupe_hash"], b["dedupe_hash"])


if __name__ == "__main__":
    unittest.main()
