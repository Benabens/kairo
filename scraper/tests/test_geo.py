"""Pays d'une annonce, lu dans son libellé de lieu (`scoring/geo.py`).

Les libellés viennent tels quels des sources : LinkedIn (« Berlin, Berlin, Germany »),
Indeed (« Berlin, BE, DE »), pages carrières (« Remote - USA », « London - UK2 »).
"""

from __future__ import annotations

import unittest

from scoring.geo import countries_of


class CountryNameTests(unittest.TestCase):
    def test_country_named_in_full(self) -> None:
        self.assertEqual(countries_of("Berlin, Berlin, Germany"), ("DE",))
        self.assertEqual(countries_of("Poissy, Île-de-France, France"), ("FR",))
        self.assertEqual(countries_of("Taipei, Taipei City, Taiwan"), ("TW",))
        self.assertEqual(countries_of("Shanghai, Shanghai, China"), ("CN",))
        self.assertEqual(countries_of("Hong Kong, Hong Kong SAR"), ("HK",))
        self.assertEqual(countries_of("Dublin, County Dublin, Ireland"), ("IE",))

    def test_short_and_native_names(self) -> None:
        self.assertEqual(countries_of("London, England, UK"), ("GB",))
        self.assertEqual(countries_of("New York, NY, US"), ("US",))
        self.assertEqual(countries_of("Remote - USA"), ("US",))
        self.assertEqual(countries_of("Zürich, Schweiz"), ("CH",))
        self.assertEqual(countries_of("München, Deutschland"), ("DE",))
        self.assertEqual(countries_of("Singapore"), ("SG",))

    def test_decorated_labels(self) -> None:
        self.assertEqual(countries_of("Germany (hybride)"), ("DE",))
        self.assertEqual(countries_of("New York, NY • United States"), ("US",))
        self.assertEqual(countries_of("Remote (United States"), ("US",))
        self.assertEqual(countries_of("Remote Canada"), ("CA",))


class CountryCodeTests(unittest.TestCase):
    def test_three_segments_end_with_the_country_code(self) -> None:
        # Indeed : ville, région, pays.
        self.assertEqual(countries_of("Berlin, BE, DE"), ("DE",))
        self.assertEqual(countries_of("Vancouver, BC, CA"), ("CA",))
        self.assertEqual(countries_of("Bengaluru, KA, IN"), ("IN",))
        self.assertEqual(countries_of("Tel Aviv-Yafo, TA, IL"), ("IL",))
        self.assertEqual(countries_of("London, ENG, GB"), ("GB",))

    def test_two_segments_with_a_us_state(self) -> None:
        # « CA » = Californie, « IL » = Illinois, « IN » = Indiana quand il n'y a que la ville.
        self.assertEqual(countries_of("Palo Alto, CA"), ("US",))
        self.assertEqual(countries_of("Chicago, IL"), ("US",))
        self.assertEqual(countries_of("Indianapolis, IN"), ("US",))
        self.assertEqual(countries_of("Cambridge, MA"), ("US",))
        self.assertEqual(countries_of("Washington, D.C."), ("US",))

    def test_two_segments_where_the_city_settles_it(self) -> None:
        self.assertEqual(countries_of("Berlin, DE"), ("DE",))
        self.assertEqual(countries_of("Toronto, CA"), ("CA",))
        self.assertEqual(countries_of("Tel Aviv, IL"), ("IL",))
        self.assertEqual(countries_of("Paris, FR"), ("FR",))
        self.assertEqual(countries_of("13, KR"), ("KR",))  # Indeed, région numérique

    def test_a_known_city_wins_over_a_two_letter_code(self) -> None:
        # « SG » = canton de Saint-Gall, « BE » = canton de Berne : la ville tranche.
        self.assertEqual(countries_of("St. Gallen, SG"), ("CH",))
        self.assertEqual(countries_of("Bern, BE"), ("CH",))

    def test_germany_before_delaware(self) -> None:
        # « DE » : l'Allemagne publie bien plus d'offres que le Delaware, sauf ses villes.
        self.assertEqual(countries_of("Walldorf, DE"), ("DE",))
        self.assertEqual(countries_of("Erlangen, DE"), ("DE",))
        self.assertEqual(countries_of("Wilmington, DE"), ("US",))
        self.assertEqual(countries_of("Dover, DE"), ("US",))

    def test_a_code_that_is_a_country_and_a_province(self) -> None:
        self.assertEqual(countries_of("Bratislava, SK"), ("SK",))
        self.assertEqual(countries_of("Saskatoon, SK"), ("CA",))

    def test_canadian_province(self) -> None:
        self.assertEqual(countries_of("London, ON"), ("CA",))
        self.assertEqual(countries_of("Montréal, QC"), ("CA",))


class CityTests(unittest.TestCase):
    def test_city_alone(self) -> None:
        self.assertEqual(countries_of("San Francisco"), ("US",))
        self.assertEqual(countries_of("Paris"), ("FR",))
        self.assertEqual(countries_of("Zurich"), ("CH",))
        self.assertEqual(countries_of("Seoul"), ("KR",))
        self.assertEqual(countries_of("Tel Aviv"), ("IL",))

    def test_city_with_an_office_suffix(self) -> None:
        self.assertEqual(countries_of("London - UK2"), ("GB",))
        self.assertEqual(countries_of("Bengaluru - BLR1"), ("IN",))
        self.assertEqual(countries_of("San Francisco Office"), ("US",))
        self.assertEqual(countries_of("New York City"), ("US",))
        self.assertEqual(countries_of("Greater Paris Metropolitan Region"), ("FR",))

    def test_us_state_in_full(self) -> None:
        self.assertEqual(countries_of("Remote - California"), ("US",))
        self.assertEqual(countries_of("Maryland"), ("US",))

    def test_us_state_code_alone(self) -> None:
        self.assertEqual(countries_of("Remote, OR"), ("US",))
        self.assertEqual(countries_of("Remote - DC"), ("US",))


class SeveralPlacesTests(unittest.TestCase):
    def test_every_listed_place_counts(self) -> None:
        self.assertEqual(
            countries_of("London, United Kingdom; New York, NY, United States"), ("GB", "US")
        )
        self.assertEqual(countries_of("Shanghai or Hong Kong"), ("CN", "HK"))
        self.assertEqual(countries_of("Amsterdam, Netherlands | Berlin, Germany"), ("NL", "DE"))
        self.assertEqual(countries_of("Singapore and Sydney"), ("SG", "AU"))

    def test_same_country_once(self) -> None:
        self.assertEqual(countries_of("Chicago or New York"), ("US",))


class UnknownTests(unittest.TestCase):
    def test_no_place_is_no_country(self) -> None:
        for label in (
            "",
            None,
            "Remote",
            "Hybrid",
            "Online",
            "In-Office",
            "N/A",
            "Flexible - Any SpaceX Site",
            "Europe",
            "Remote - CA",
        ):
            self.assertEqual(countries_of(label), (), label)


if __name__ == "__main__":
    unittest.main()
