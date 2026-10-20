"""Doublons entre sources : la même annonce vue par LinkedIn, Indeed et la page carrières.

Cas du catalogue au 12/10/2026 : Amazon « 2027 Software Dev Engineer Intern - Germany » à
Berlin, quatre lignes ; Apple à Zurich et Microsoft à Dublin, deux lignes chacune.
"""

from __future__ import annotations

import unittest

from dedupe import cluster_key, company_key, elect, gather, title_key
from scoring.geo import city_key

AMAZON = "2027 Software Dev Engineer Intern - Germany"


def key(title: str, company: str, location: str, space: str = "internship") -> str:
    return cluster_key(title, company, location, space)


class CompanyKeyTests(unittest.TestCase):
    def test_amazon_under_its_names(self) -> None:
        names = ("Amazon", "Amazon.com", "Amazon Web Services (AWS)", "Amazon Web Services", "AWS")
        self.assertEqual({company_key(n) for n in names}, {"amazon"})

    def test_legal_forms_and_descriptors_fall(self) -> None:
        self.assertEqual(company_key("Palantir Technologies"), company_key("Palantir"))
        self.assertEqual(company_key("Intel Corporation"), company_key("Intel"))
        self.assertEqual(company_key("DV Trading Inc."), company_key("DV Trading LLC"))
        self.assertEqual(company_key("Electronic Arts (EA)"), company_key("Electronic Arts"))
        self.assertEqual(company_key("Jems Group"), company_key("JEMS"))
        self.assertEqual(company_key("Dassault Systèmes"), company_key("DASSAULT SYSTEMES"))

    def test_listed_aliases(self) -> None:
        self.assertEqual(company_key("NVIDIA AI"), company_key("NVIDIA"))
        self.assertEqual(company_key("Mistral AI"), company_key("Mistral"))
        self.assertEqual(company_key("IMC Financial Markets"), company_key("IMC Trading"))

    def test_a_short_name_shared_by_two_companies_is_no_alias(self) -> None:
        # « SIG » : Susquehanna pour les uns, l'emballeur suisse SIG Group pour les autres.
        self.assertNotEqual(
            company_key("SIG Group"), company_key("Susquehanna International Group")
        )

    def test_different_companies_stay_different(self) -> None:
        self.assertNotEqual(company_key("Affirm"), company_key("Samsara"))
        self.assertNotEqual(company_key("Google"), company_key("Google DeepMind"))
        self.assertNotEqual(company_key("Hitachi Energy"), company_key("Hitachi Rail"))

    def test_a_name_made_only_of_a_descriptor_is_kept(self) -> None:
        self.assertEqual(company_key("Group"), "group")
        self.assertEqual(company_key(""), "")


class TitleKeyTests(unittest.TestCase):
    def test_gender_markers_fall(self) -> None:
        self.assertEqual(title_key("Stage Data Engineer (H/F)"), title_key("Stage Data Engineer"))
        self.assertEqual(
            title_key("Werkstudent Softwareentwicklung (m/w/d)"),
            title_key("Werkstudent Softwareentwicklung"),
        )
        self.assertEqual(
            title_key("IA Engineer Intern (x/f/m) - Paris"), title_key("IA Engineer Intern - Paris")
        )

    def test_what_tells_two_postings_apart_stays(self) -> None:
        self.assertNotEqual(
            title_key("Software Engineer Intern 2026"), title_key("Software Engineer Intern 2027")
        )
        self.assertNotEqual(
            title_key("Software Engineer Intern - Backend"),
            title_key("Software Engineer Intern - Frontend"),
        )


class CityKeyTests(unittest.TestCase):
    def test_same_city_across_sources(self) -> None:
        self.assertEqual(city_key("Berlin, Berlin, Germany"), city_key("Berlin, BE, DE"))
        self.assertEqual(city_key("Zurich, Zurich, Switzerland"), city_key("Zürich, ZH, CH"))
        self.assertEqual(city_key("Dublin, County Dublin, Ireland"), city_key("Dublin, D, IE"))
        self.assertEqual(city_key("Warsaw, Mazowieckie, Poland"), city_key("Warszawa, MZ, PL"))
        self.assertEqual(city_key("Munich, Bavaria, Germany"), city_key("München, BY, DE"))
        self.assertEqual(city_key("Greater London, England, UK"), city_key("London, ENG, GB"))
        self.assertEqual(city_key("Paris 1er, A8, FR"), city_key("Paris, Île-de-France, France"))
        self.assertEqual(
            city_key("Tel Aviv-Yafo, Tel Aviv District, Israel"), city_key("תל אביב -יפו, TA, IL")
        )
        self.assertEqual(city_key("Shanghai, Shanghai, China"), city_key("上海市, C23, CN"))

    def test_different_cities(self) -> None:
        self.assertNotEqual(city_key("Zurich, Switzerland"), city_key("Mountain View, CA"))
        self.assertNotEqual(city_key("Berlin, Germany"), city_key("Amsterdam, Netherlands"))

    def test_no_city(self) -> None:
        self.assertEqual(city_key("Remote"), "remote")
        self.assertEqual(city_key("Télétravail"), "remote")
        self.assertEqual(city_key(""), "")
        self.assertEqual(city_key(None), "")


class ClusterKeyTests(unittest.TestCase):
    def test_amazon_berlin_four_rows_one_key(self) -> None:
        rows = [
            (AMAZON, "Amazon", "Berlin, Berlin, Germany"),
            (AMAZON, "Amazon Web Services (AWS)", "Berlin, Berlin, Germany"),
            (AMAZON, "Amazon.com", "Berlin, BE, DE"),
            (AMAZON, "Amazon Web Services", "Berlin, BE, DE"),
        ]
        self.assertEqual(len({key(*r) for r in rows}), 1)

    def test_apple_zurich_and_microsoft_dublin(self) -> None:
        apple = "Internship Computer Vision & Machine Learning Research"
        self.assertEqual(
            key(apple, "Apple", "Zurich, Zurich, Switzerland"),
            key(apple, "Apple", "Zürich, ZH, CH"),
        )
        microsoft = "Software Engineer Internship Opportunities"
        self.assertEqual(
            key(microsoft, "Microsoft", "Dublin, County Dublin, Ireland"),
            key(microsoft, "Microsoft", "Dublin, D, IE"),
        )

    def test_another_city_title_company_or_space_is_another_posting(self) -> None:
        base = key(AMAZON, "Amazon", "Berlin, Berlin, Germany")
        self.assertNotEqual(base, key(AMAZON, "Amazon", "Amsterdam, North Holland, Netherlands"))
        self.assertNotEqual(
            base,
            key(
                "2027 Software Dev Engineer Intern - Netherlands",
                "Amazon",
                "Berlin, Berlin, Germany",
            ),
        )
        self.assertNotEqual(base, key(AMAZON, "Zalando", "Berlin, Berlin, Germany"))
        self.assertNotEqual(base, key(AMAZON, "Amazon", "Berlin, Berlin, Germany", space="job"))

    def test_nothing_to_compare_gives_no_key(self) -> None:
        self.assertEqual(key("", "Amazon", "Berlin"), "")
        self.assertEqual(key("Software Engineer", "", "Berlin"), "")


def row(
    id_: str,
    source: str,
    *,
    description: bool = False,
    owner_only: bool | None = None,
    seen: str = "2026-10-01",
    url: str | None = None,
    location: str = "Berlin, BE, DE",
) -> dict:
    # Comme en base (070) : une source hors liste blanche est réservée au propriétaire.
    reserved = not source.startswith(("ats:", "custom:")) if owner_only is None else owner_only
    return {
        "id": id_,
        "source": source,
        "has_description": description,
        "owner_only": reserved,
        "scraped_at": seen,
        "url": url or f"https://example.test/{id_}",
        "location": location,
    }


class ElectTests(unittest.TestCase):
    def test_the_careers_page_is_kept_over_the_aggregators(self) -> None:
        members = [
            row("li", "linkedin", seen="2026-09-01"),
            row("in", "indeed", description=True, seen="2026-09-02"),
            row("gh", "ats:greenhouse:amazon", description=True, seen="2026-10-05"),
        ]
        self.assertEqual(elect(members), {"gh": None, "li": "gh", "in": "gh"})

    def test_a_row_with_its_text_is_kept_over_a_bare_one(self) -> None:
        members = [
            row("li", "linkedin", seen="2026-09-01"),
            row("in", "indeed", description=True, seen="2026-09-20"),
        ]
        self.assertEqual(elect(members), {"in": None, "li": "in"})

    def test_among_equals_the_oldest_stays(self) -> None:
        members = [
            row("b", "linkedin", seen="2026-09-10"),
            row("a", "linkedin", seen="2026-09-03"),
            row("c", "linkedin", seen="2026-09-03"),
        ]
        self.assertEqual(elect(members), {"a": None, "b": "a", "c": "a"})

    def test_visibility_is_the_flag_of_the_row_not_the_name_of_its_source(self) -> None:
        # Une ligne « ats: » peut être réservée au propriétaire (`owner_only`) : la ligne
        # ouverte à tous reste, sinon les autres comptes ne verraient plus l'annonce.
        members = [
            row(
                "reserved",
                "ats:greenhouse:acme",
                description=True,
                owner_only=True,
                seen="2026-09-01",
            ),
            row("open", "custom:devpost", description=True, seen="2026-10-05"),
        ]
        self.assertEqual(elect(members), {"open": None, "reserved": "open"})

    def test_two_postings_on_the_same_careers_page_are_two_offers(self) -> None:
        # Un ATS liste chaque annonce une fois : deux lignes = deux postes (équipes, saisons).
        members = [
            row("gh1", "ats:greenhouse:janestreet", description=True, url="https://gh/1"),
            row("gh2", "ats:greenhouse:janestreet", description=True, url="https://gh/2"),
            row("li", "linkedin"),
        ]
        got = elect(members)
        self.assertIsNone(got["gh1"])
        self.assertIsNone(got["gh2"])
        self.assertIn(got["li"], ("gh1", "gh2"))

    def test_another_country_is_another_posting(self) -> None:
        members = [
            row("uk", "linkedin", location="Cambridge, England, UK"),
            row("us", "linkedin", location="Cambridge, MA"),
        ]
        self.assertEqual(elect(members), {"uk": None, "us": None})

    def test_a_posting_open_in_several_countries_gathers_the_rows_of_each(self) -> None:
        members = [
            row("gh", "ats:greenhouse:x", description=True, location="London, Paris, Tokyo"),
            row("fr", "linkedin", location="Paris, Île-de-France, France"),
            row("jp", "linkedin", location="Tokyo, Tokyo, Japan"),
        ]
        self.assertEqual(elect(members), {"gh": None, "fr": "gh", "jp": "gh"})
        self.assertEqual(elect(list(reversed(members))), {"gh": None, "fr": "gh", "jp": "gh"})

    def test_a_row_only_hides_behind_a_posting_that_lists_its_city(self) -> None:
        # Une liste récente, une page « Paris » plus ancienne d'un autre board, une ligne
        # Tokyo d'un agrégateur : Tokyo ne passe jamais derrière l'annonce de Paris.
        members = [
            row(
                "list",
                "ats:greenhouse:x",
                description=True,
                seen="2026-10-05",
                location="London, Paris, Tokyo",
            ),
            row(
                "paris",
                "ats:lever:x",
                description=True,
                seen="2026-09-01",
                location="Paris, France",
            ),
            row("tokyo", "linkedin", location="Tokyo, Tokyo, Japan"),
            row("zurich", "linkedin", location="Zurich, Zurich, Switzerland"),
        ]
        want = {"list": None, "paris": "list", "tokyo": "list", "zurich": None}
        self.assertEqual(elect(members), want)
        self.assertEqual(elect(list(reversed(members))), want)

    def test_a_reserved_list_never_hides_a_row_open_to_everyone(self) -> None:
        members = [
            row(
                "list",
                "ats:greenhouse:x",
                description=True,
                owner_only=True,
                location="London, Paris, Tokyo",
            ),
            row("paris", "custom:board", description=True, location="Paris, France"),
            row("tokyo", "linkedin", location="Tokyo, Tokyo, Japan"),
        ]
        self.assertEqual(elect(members), {"list": None, "paris": None, "tokyo": "list"})

    def test_a_list_that_names_another_city_is_another_posting(self) -> None:
        # Deux annonces à plusieurs lieux, de deux boards : la seconde nomme Zurich, que la
        # première n'a pas. Elle reste, et la ligne de Zurich passe derrière ELLE.
        members = [
            row(
                "one",
                "ats:greenhouse:x",
                description=True,
                seen="2026-09-01",
                location="London, Paris",
            ),
            row(
                "two", "ats:lever:x", description=True, seen="2026-10-01", location="Paris, Zurich"
            ),
            row("zurich", "linkedin", location="Zurich, Zurich, Switzerland"),
            row("paris", "linkedin", location="Paris, Île-de-France, France"),
        ]
        self.assertEqual(
            elect(members), {"one": None, "two": None, "zurich": "two", "paris": "one"}
        )

    def test_the_same_city_name_in_another_country_is_not_listed(self) -> None:
        members = [
            row(
                "list",
                "ats:greenhouse:x",
                description=True,
                location="Cambridge, England, UK; Paris, France",
            ),
            row("us", "linkedin", location="Cambridge, MA"),
        ]
        self.assertEqual(elect(members), {"list": None, "us": None})

    def test_alone_is_not_a_duplicate(self) -> None:
        self.assertEqual(elect([row("a", "linkedin")]), {"a": None})

    def test_order_of_the_rows_does_not_matter(self) -> None:
        members = [
            row("li", "linkedin"),
            row("in", "indeed", description=True),
            row("gh", "ats:lever:x", description=True),
        ]
        self.assertEqual(elect(members), elect(list(reversed(members))))


def placed(
    id_: str, source: str, title: str, company: str, location: str, space: str, **more
) -> dict:
    """Une ligne du catalogue telle que la passe des doublons la lit (`rerank`)."""
    return {
        **row(id_, source, location=location, **more),
        "cluster_key": cluster_key(title, company, location, space),
    }


def verdict(rows: list[dict]) -> dict[str, str | None]:
    """Ce que `rerank.plan_duplicates` décide : chaque groupe d'annonce, puis son élection."""
    out: dict[str, str | None] = {r["id"]: None for r in rows}
    for members in gather(rows):
        out.update(elect(members))
    return out


class OtherSpaceTests(unittest.TestCase):
    """Une copie d'agrégateur rangée « stage » par la recherche qui l'a trouvée, et l'annonce de
    la page carrière qui dit « emploi » : la même annonce (cas du catalogue au 20/10/2026 —
    48 copies, dont 35 sans texte). C'est la page carrière qui dit ce qu'est l'annonce."""

    def test_a_copy_joins_the_careers_page_whatever_space_it_was_filed_in(self) -> None:
        rows = [
            placed("gh", "ats:greenhouse:drweng", "Quantitative Researcher Equities", "DRW",
                   "London, Singapore", "job", description=True),
            placed("li", "linkedin", "Quantitative Researcher Equities", "DRW",
                   "London, England, UK", "internship"),
        ]
        self.assertEqual(verdict(rows), {"gh": None, "li": "gh"})

    def test_same_with_a_single_city(self) -> None:
        rows = [
            placed("gh", "ats:greenhouse:imc", "Machine Learning Engineer", "IMC Trading",
                   "London, United Kingdom", "job", description=True),
            placed("li", "linkedin", "Machine Learning Engineer", "IMC Trading",
                   "London, England, UK", "internship"),
        ]
        self.assertEqual(verdict(rows), {"gh": None, "li": "gh"})

    def test_two_careers_pages_in_two_spaces_stay_two_postings(self) -> None:
        rows = [
            placed("campus", "ats:eightfold:campusjobs.mlp.com", "Quant Researcher", "Millennium",
                   "London", "internship", description=True),
            placed("pro", "ats:eightfold:mlp.eightfold.ai", "Quant Researcher", "Millennium",
                   "London", "job", description=True),
            placed("li", "linkedin", "Quant Researcher", "Millennium", "London, England, UK",
                   "internship"),
        ]
        got = verdict(rows)
        self.assertEqual((got["campus"], got["pro"]), (None, None))
        self.assertEqual(got["li"], "campus")  # la copie rejoint celle de son espace

    def test_a_copy_never_bridges_two_careers_pages_of_different_spaces(self) -> None:
        # Une annonce « emploi » à deux villes et un stage d'un autre board, même titre, à
        # Londres : la copie qui les relie ne fait pas passer le stage derrière l'emploi.
        rows = [
            placed("pro", "ats:eightfold:mlp.eightfold.ai", "Quant Researcher", "Millennium",
                   "London, Singapore", "job", description=True),
            placed("campus", "ats:eightfold:campusjobs.mlp.com", "Quant Researcher", "Millennium",
                   "London", "internship", description=True),
            placed("li", "linkedin", "Quant Researcher", "Millennium", "London, England, UK",
                   "internship"),
        ]
        got = verdict(rows)
        self.assertEqual((got["pro"], got["campus"]), (None, None))
        self.assertIn(got["li"], ("pro", "campus"))

    def test_two_copies_never_join_across_spaces_even_through_a_list_of_cities(self) -> None:
        rows = [
            placed("hub", "linkedin", "Quant Researcher", "Acme", "London, Paris", "job"),
            placed("one", "indeed", "Quant Researcher", "Acme", "London, England, UK",
                   "internship"),
        ]
        self.assertEqual(verdict(rows), {"hub": None, "one": None})

    def test_without_a_careers_page_the_space_still_tells_two_copies_apart(self) -> None:
        rows = [
            placed("li", "linkedin", "Software Engineer", "Acme", "London", "internship"),
            placed("in", "indeed", "Software Engineer", "Acme", "London", "job"),
        ]
        self.assertEqual(verdict(rows), {"li": None, "in": None})


if __name__ == "__main__":
    unittest.main()
