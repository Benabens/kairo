"""Les listes du bloc « Education » d'un board Greenhouse (API publique). Aucun réseau : un
faux `get` rejoue ce que l'API a rendu le 09/10 pour wehrtyou — la recherche d'école y est une
sous-chaîne, insensible à la casse mais PAS aux accents (« EPFL » et « École… » ne trouvent
rien ; « Lausanne » et « Ecole Polytechnique Fédérale de Lausanne » trouvent)."""

from __future__ import annotations

import json
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from apply import greenhouse

LISTS = json.loads(
    (Path(__file__).parent / "fixtures" / "copilot" / "wehrtyou_education.json").read_text("utf-8")
)
SCHOOLS = [
    "Ecole Polytechnique",
    "Ecole Polytechnique Fédérale de Lausanne",
    "University of Lausanne",
]
EPFL = "Ecole Polytechnique Fédérale de Lausanne"


class Api:
    def __init__(self, *, per_page: int = 100, down: tuple[str, ...] = ()) -> None:
        self.urls: list[str] = []
        self.per_page, self.down = per_page, down

    def __call__(self, url: str) -> dict:
        self.urls.append(url)
        parsed = urlparse(url)
        assert parsed.netloc == "boards-api.greenhouse.io", url
        what = parsed.path.rsplit("/", 1)[1]
        if what in self.down:
            raise OSError("503")
        query = parse_qs(parsed.query)
        if what == "schools":
            term = query.get("term", [""])[0]
            texts = [s for s in SCHOOLS if term.lower() in s.lower()] if term else []
        else:
            texts = LISTS[what]
        page = int(query.get("page", ["1"])[0])
        chunk = texts[(page - 1) * self.per_page : page * self.per_page]
        return {
            "items": [{"id": i, "text": t} for i, t in enumerate(chunk)],
            "meta": {"total_count": len(texts), "per_page": self.per_page},
        }


class EducationListsTests(unittest.TestCase):
    def test_degrees_and_disciplines_of_the_board(self) -> None:
        api = Api()
        got = greenhouse.fetch_education("wehrtyou", get=api)
        self.assertEqual(got["degrees"], LISTS["degrees"])
        self.assertEqual(got["disciplines"], LISTS["disciplines"])
        self.assertEqual(got["schools"], [])
        self.assertTrue(all("/v1/boards/wehrtyou/education/" in u for u in api.urls))

    def test_a_long_list_is_read_page_after_page(self) -> None:
        got = greenhouse.fetch_education("wehrtyou", get=Api(per_page=10))
        self.assertEqual(got["disciplines"], LISTS["disciplines"])

    def test_the_school_is_found_by_its_words_when_its_name_is_not(self) -> None:
        api = Api()
        got = greenhouse.fetch_education(
            "wehrtyou", ["EPFL", "École Polytechnique Fédérale de Lausanne"], get=api
        )
        self.assertIn(EPFL, got["schools"])
        # Les noms d'abord, puis leurs mots — et jamais plus de quelques requêtes.
        terms = [parse_qs(urlparse(u).query)["term"][0] for u in api.urls if "/schools" in u]
        self.assertEqual(terms[:2], ["EPFL", "École Polytechnique Fédérale de Lausanne"])
        self.assertLessEqual(len(terms), greenhouse.MAX_SCHOOL_SEARCHES)

    def test_the_search_stops_as_soon_as_a_name_is_an_option(self) -> None:
        api = Api()
        got = greenhouse.fetch_education("wehrtyou", [EPFL, "EPFL"], get=api)
        self.assertEqual(got["schools"], [EPFL])
        self.assertEqual(len([u for u in api.urls if "/schools" in u]), 1)

    def test_one_list_down_does_not_lose_the_others(self) -> None:
        got = greenhouse.fetch_education(
            "wehrtyou", ["EPFL"], get=Api(down=("disciplines", "schools"))
        )
        self.assertEqual(got["degrees"], LISTS["degrees"])
        self.assertEqual((got["disciplines"], got["schools"]), ([], []))

    def test_only_a_board_name_reaches_the_api(self) -> None:
        for bad in ("", "a/b", "wehrtyou?x=1", "../jobs", None):
            with self.assertRaises(ValueError):
                greenhouse.fetch_education(bad, get=Api())


if __name__ == "__main__":
    unittest.main()
