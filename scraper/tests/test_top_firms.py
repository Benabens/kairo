"""Les firmes de tête (`top_firms.yaml`, `scoring/top_firms.py`) : qui en est une, pour quel
compte. Une entreprise n'en est une que par un de ses noms écrits au catalogue — jamais par
ressemblance (« Apple Bank » n'est pas Apple, « MAN SE » n'est pas Man Group)."""

from __future__ import annotations

import unittest

from scoring import top_firms

CATALOGUE = top_firms.load()


class CatalogueTests(unittest.TestCase):
    def test_a_firm_is_known_by_the_names_the_catalogue_writes(self) -> None:
        self.assertEqual(CATALOGUE.firm_of("Citadel Securities").name, "Citadel Securities")
        self.assertEqual(CATALOGUE.firm_of("citadel securities").name, "Citadel Securities")
        self.assertEqual(CATALOGUE.firm_of("Citadel").name, "Citadel")
        self.assertEqual(CATALOGUE.firm_of("Amazon.com").name, "Amazon")
        self.assertEqual(CATALOGUE.firm_of("Amazon Web Services (AWS)").name, "Amazon")
        self.assertEqual(CATALOGUE.firm_of("The D. E. Shaw Group").name, "D. E. Shaw")
        self.assertEqual(CATALOGUE.firm_of("Balyasny Asset Management L.P.").name, "Balyasny")

    def test_a_lookalike_name_is_not_a_firm(self) -> None:
        for name in ("Apple Bank", "Meta Viable Solutions", "MAN SE", "Da Vinci College",
                     "Google Developer Group at FIU", "Mavenir", "Virtusa", "", None):
            self.assertIsNone(CATALOGUE.firm_of(name), name)


class AccountTests(unittest.TestCase):
    def test_without_a_list_every_firm_of_the_catalogue_counts(self) -> None:
        mine = top_firms.for_account(CATALOGUE, [])
        for company in ("Citadel", "Optiver", "Goldman Sachs", "OpenAI", "Google"):
            self.assertIsNotNone(mine.firm_of(company), company)
        self.assertIsNone(mine.firm_of("Ubisoft"))

    def test_a_list_brings_its_firms_and_the_categories_it_touches(self) -> None:
        mine = top_firms.for_account(CATALOGUE, ["Jane Street", "Citadel", "Google", "Ubisoft"])
        # Ses firmes, même hors du catalogue (le nom tel qu'il l'a écrit).
        self.assertEqual(mine.firm_of("Ubisoft").name, "Ubisoft")
        self.assertIsNone(mine.firm_of("Ubisoft Paris"))
        # Les catégories que sa liste touche : trading, fonds, grandes entreprises tech.
        for company in ("Millennium", "Susquehanna International Group", "Point72", "NVIDIA"):
            self.assertIsNotNone(mine.firm_of(company), company)
        # Celles qu'elle ne touche pas : ni banque, ni laboratoire d'IA.
        for company in ("Goldman Sachs", "JPMorganChase", "OpenAI"):
            self.assertIsNone(mine.firm_of(company), company)

    def test_a_list_name_that_is_a_catalogue_alias_brings_the_whole_firm(self) -> None:
        mine = top_firms.for_account(CATALOGUE, ["Amazon"])
        self.assertEqual(mine.firm_of("Amazon Web Services (AWS)").name, "Amazon")

    def test_the_key_changes_with_the_list_only(self) -> None:
        same = top_firms.for_account(CATALOGUE, ["Citadel", "Jane Street"])
        self.assertEqual(same.key, top_firms.for_account(CATALOGUE, ["jane street", "Citadel"]).key)
        self.assertNotEqual(same.key, top_firms.for_account(CATALOGUE, ["Citadel"]).key)
        self.assertNotEqual(same.key, top_firms.for_account(CATALOGUE, []).key)


if __name__ == "__main__":
    unittest.main()
