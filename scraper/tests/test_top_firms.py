"""Le catalogue des firmes (`top_firms.yaml`) et les entreprises cibles d'un compte
(`scoring/top_firms.py`). Une entreprise n'est reconnue que par un de ses noms écrits — au
catalogue, dans la liste du compte ou dans son Réseau — jamais par ressemblance (« Apple Bank »
n'est pas Apple, « MAN SE » n'est pas Man Group)."""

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


def row(company: str, tier: int, *names: str) -> dict:
    """Une ligne de `kairo_company_targets` (migration 175) : le nom, le niveau, les noms."""
    return {"company": company, "tier": tier, "names": [company, *names]}


class AccountTests(unittest.TestCase):
    """Les entreprises cibles d'UN compte : SA liste (migration 175), jamais posée d'office."""

    def test_without_a_list_no_firm_counts(self) -> None:
        mine = top_firms.for_account(CATALOGUE, [])
        for company in ("Citadel", "Optiver", "Goldman Sachs", "OpenAI", "Google"):
            self.assertIsNone(mine.target_of(company), company)

    def test_a_listed_firm_counts_with_its_tier_and_nothing_else(self) -> None:
        mine = top_firms.for_account(
            CATALOGUE, [row("Goldman Sachs", 1), row("Optiver", 2), row("Ubisoft", 2)]
        )
        self.assertEqual(mine.target_of("Goldman Sachs"), top_firms.Target("Goldman Sachs", 1))
        self.assertEqual(mine.target_of("optiver"), top_firms.Target("Optiver", 2))
        # Une entreprise hors du catalogue : sous le nom écrit, et lui seul.
        self.assertEqual(mine.target_of("Ubisoft").tier, 2)
        self.assertIsNone(mine.target_of("Ubisoft Paris"))
        # Ni les autres banques, ni le reste du trading : seulement ce qui est coché.
        for company in ("JPMorganChase", "Morgan Stanley", "Jane Street", "IMC Trading"):
            self.assertIsNone(mine.target_of(company), company)

    def test_the_catalogue_brings_the_exact_names_of_a_listed_firm(self) -> None:
        mine = top_firms.for_account(CATALOGUE, [row("JPMorgan", 2), row("Amazon", 1)])
        self.assertEqual(mine.target_of("JPMorganChase"), top_firms.Target("JPMorgan", 2))
        self.assertEqual(mine.target_of("Amazon Web Services (AWS)").name, "Amazon")
        self.assertIsNone(mine.target_of("JPMorgan Asset Partners"))  # pas par ressemblance

    def test_the_names_of_the_network_count_too(self) -> None:
        # « Qube Research & Technologies » : alias posé par la personne dans son Réseau.
        mine = top_firms.for_account(CATALOGUE, [row("Ma QRT", 1, "Qube Research & Technologies")])
        self.assertEqual(mine.target_of("Qube Research & Technologies").name, "Ma QRT")

    def test_a_company_named_by_two_entries_takes_the_higher_tier(self) -> None:
        mine = top_firms.for_account(CATALOGUE, [row("AWS", 2), row("Amazon", 1)])
        self.assertEqual(mine.target_of("Amazon Web Services").tier, 1)

    def test_the_key_changes_with_the_names_and_tiers_only(self) -> None:
        same = top_firms.for_account(CATALOGUE, [row("Citadel", 1), row("Jane Street", 2)])
        moved = top_firms.for_account(CATALOGUE, [row("Jane Street", 2), row("Citadel", 1)])
        self.assertEqual(same.key, moved.key)  # l'ordre dans un niveau ne change pas le classement
        renamed = top_firms.for_account(CATALOGUE, [row("Citadel", 1), row("JANE STREET", 2)])
        self.assertNotEqual(same.key, renamed.key)  # le nom écrit est dit dans la raison
        promoted = top_firms.for_account(CATALOGUE, [row("Citadel", 1), row("Jane Street", 1)])
        self.assertNotEqual(same.key, promoted.key)
        self.assertNotEqual(same.key, top_firms.for_account(CATALOGUE, [row("Citadel", 1)]).key)
        self.assertEqual(top_firms.for_account(CATALOGUE, []).key, "")


class AppCopyTests(unittest.TestCase):
    def test_the_app_reads_the_same_catalogue(self) -> None:
        # Échoue quand `top_firms.yaml` change sans sa copie : `uv run python -m scoring.top_firms
        # > ../app/src/lib/fixtures/top-firms.json`.
        self.assertEqual(
            top_firms.APP_COPY_PATH.read_text(encoding="utf-8"), top_firms.app_copy(CATALOGUE)
        )


if __name__ == "__main__":
    unittest.main()
