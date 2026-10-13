"""Pays d'une annonce, lu dans son libellé de lieu (`scoring/geo.py`).

Les libellés viennent tels quels des sources : LinkedIn (« Berlin, Berlin, Germany »),
Indeed (« Berlin, BE, DE »), pages carrières (« Remote - USA », « London - UK2 »).
"""

from __future__ import annotations

import unittest

from scoring.geo import city_key, city_keys, countries_of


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


class CityListTests(unittest.TestCase):
    """Une annonce à plusieurs lieux : une page carrière les écrit dans UN libellé, séparés
    par des virgules, là où un agrégateur fait une ligne par ville."""

    def test_a_list_of_cities_names_every_country(self) -> None:
        self.assertEqual(countries_of("London, Paris, Hong Kong, Tokyo"), ("GB", "FR", "HK", "JP"))
        self.assertEqual(countries_of("New York, London, or Paris"), ("US", "GB", "FR"))
        self.assertEqual(
            countries_of("London, Paris, Wrocław, Zurich, Dubai, Aarhus, Amsterdam"),
            ("GB", "FR", "PL", "CH", "AE", "DK", "NL"),
        )
        self.assertEqual(countries_of("New York, NY, London"), ("US", "GB"))
        # Une ville-État compte comme une ville.
        self.assertEqual(countries_of("Hong Kong, Singapore"), ("HK", "SG"))
        self.assertEqual(countries_of("London, Singapore"), ("GB", "SG"))
        self.assertEqual(countries_of("London, Paris, New York"), ("GB", "FR", "US"))

    def test_every_city_of_a_list_is_a_place_of_the_posting(self) -> None:
        self.assertEqual(
            city_keys("London, Paris, Hong Kong, Tokyo"), ("london", "paris", "hong kong", "tokyo")
        )
        self.assertEqual(city_keys("New York, London, or Paris"), ("new york", "london", "paris"))
        self.assertEqual(city_keys("Shanghai or Hong Kong"), ("shanghai", "hong kong"))
        self.assertEqual(city_key("London, Paris, Hong Kong, Tokyo"), "london")

    def test_a_city_with_its_region_and_country_stays_one_place(self) -> None:
        for label, country, city in (
            ("Zurich, Zurich, Switzerland", "CH", "zurich"),
            ("Paris, Île-de-France, France", "FR", "paris"),
            ("New York, New York, United States", "US", "new york"),
            ("London, England, United Kingdom", "GB", "london"),
            ("Berlin, BE, DE", "DE", "berlin"),
            ("Dublin, County Dublin, Ireland", "IE", "dublin"),
            ("Montreal, Quebec, Canada", "CA", "montreal"),
            ("Toronto, CA", "CA", "toronto"),
            # Un nom de ville connu ailleurs, suivi de son vrai pays : le pays tranche.
            ("Cambridge, Massachusetts, United States", "US", "cambridge"),
            ("Cambridge, United States", "US", "cambridge"),
            ("San Jose, Costa Rica", "CR", "san jose"),
            # Une région qui porte le nom d'une ville n'est pas une seconde ville.
            ("Santa Clara, San Francisco Bay Area", "US", "santa clara"),
            ("Greater London, England, UK", "GB", "london"),
            ("Seattle, Washington, United States", "US", "seattle"),
            ("Redmond, Washington, United States", "US", "redmond"),
            ("Seattle, Washington", "US", "seattle"),
            ("Winterthur, Zurich, Switzerland", "CH", "winterthur"),
            ("Courbevoie, Paris, France", "FR", "courbevoie"),
            # Deux villes d'un même pays : trop proche de « ville, région » pour trancher.
            ("Berlin, Munich, Germany", "DE", "berlin"),
            # Un territoire et son pays ne sont pas deux lieux.
            ("Hong Kong, China", "HK", "hong kong"),
        ):
            self.assertEqual(countries_of(label), (country,), label)
            self.assertEqual(city_keys(label), (city,), label)

    def test_a_state_named_like_a_city_abroad_is_not_a_second_city(self) -> None:
        # « Vancouver, Washington » est aux États-Unis : Washington y est l'État, et ce
        # libellé se lit comme avant — jamais comme deux villes de deux pays.
        self.assertEqual(city_keys("Vancouver, Washington"), ("vancouver",))
        self.assertEqual(city_keys("Rome, New York, United States"), ("rome",))
        self.assertEqual(countries_of("Rome, New York, United States"), ("US",))

    def test_a_country_written_before_its_city_gives_the_city(self) -> None:
        # Workday : « Pays, Ville ».
        self.assertEqual(city_key("Switzerland, Zurich"), "zurich")
        self.assertEqual(city_key("Poland, Warsaw"), "warsaw")
        self.assertEqual(city_key("Germany, Munich"), "munich")
        self.assertEqual(countries_of("Switzerland, Zurich"), ("CH",))
        self.assertEqual(city_key("United States, California"), "united states")

    def test_letters_that_do_not_decompose_are_kept(self) -> None:
        # « ł », « ø » ne sont pas « l + accent » : elles disparaissaient du nom.
        self.assertEqual(city_key("Wrocław, Dolnośląskie, Poland"), city_key("Wroclaw, PL"))
        self.assertEqual(city_key("København, Capital Region, Denmark"), "copenhagen")
        self.assertEqual(countries_of("Wrocław"), ("PL",))

    def test_no_place_gives_no_city(self) -> None:
        self.assertEqual(city_keys(""), ())
        self.assertEqual(city_keys(None), ())
        self.assertEqual(city_keys("Remote"), ("remote",))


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
