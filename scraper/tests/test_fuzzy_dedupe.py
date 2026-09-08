"""Dédoublonnage flou : le lieu fait partie de la clé — BLOC 3."""

from __future__ import annotations

import unittest

from dedupe import fuzzy_key, location_key
from run import _collapse_fuzzy
from sources.base import RawOpportunity


def _raw(title: str, company: str, location: str, url: str, desc: str = "") -> RawOpportunity:
    return RawOpportunity(
        title=title, company=company, location=location, remote=False, url=url,
        description=desc or None, salary_min=None, salary_max=None, currency=None,
        source="test", posted_at=None, kind="internship",
    )


class LocationKeyTests(unittest.TestCase):
    def test_city_is_first_segment_normalised(self) -> None:
        self.assertEqual(location_key("Paris, France"), "paris")
        self.assertEqual(location_key("Paris, Île-de-France"), "paris")
        self.assertEqual(location_key("  Mountain View, CA "), "mountain view")

    def test_remote_synonyms_collapse(self) -> None:
        for loc in ("Remote", "Online", "Remote / Worldwide", "Télétravail"):
            self.assertEqual(location_key(loc), "remote", loc)

    def test_empty_stays_empty(self) -> None:
        self.assertEqual(location_key(""), "")
        self.assertEqual(location_key(None), "")


class FuzzyKeyTests(unittest.TestCase):
    def test_different_cities_are_different_offers(self) -> None:
        zurich = fuzzy_key("SWE Intern", "Google", "Zurich, Switzerland")
        mtv = fuzzy_key("SWE Intern", "Google", "Mountain View, CA")
        self.assertNotEqual(zurich, mtv)

    def test_same_city_variants_still_group(self) -> None:
        self.assertEqual(
            fuzzy_key("Research Engineer, ML", "Mistral", "Paris"),
            fuzzy_key("research engineer ML", "MISTRAL", "Paris, France"),
        )


class CollapseTests(unittest.TestCase):
    def test_collapse_keeps_both_cities_and_merges_same_city(self) -> None:
        items = [
            _raw("SWE Intern", "Google", "Zurich, Switzerland", "https://g/1", "long description"),
            _raw("SWE Intern", "Google", "Mountain View, CA", "https://g/2", "long description"),
            _raw("SWE Intern", "Google", "Zurich", "https://g/3"),
        ]
        kept, removed = _collapse_fuzzy(items)
        self.assertEqual(removed, 1)
        self.assertEqual(
            sorted(o.location for o in kept), ["Mountain View, CA", "Zurich, Switzerland"]
        )


if __name__ == "__main__":
    unittest.main()
