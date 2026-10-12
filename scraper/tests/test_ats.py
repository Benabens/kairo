"""La table des plateformes, côté worker : mêmes cas que l'app et l'extension
(`app/src/lib/fixtures/ats-vectors.json`). Si les deux lectures divergeaient, un formulaire que
l'extension rattache à un remplissage serait refusé par le worker — ou l'inverse."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

from apply import ats

VECTORS = json.loads(
    (Path(__file__).resolve().parents[2] / "app/src/lib/fixtures/ats-vectors.json").read_text(
        encoding="utf-8"
    )
)


class PostingTests(unittest.TestCase):
    def test_the_posting_an_address_designates(self) -> None:
        for v in VECTORS["postings"]:
            with self.subTest(v["url"]):
                p = ats.posting_of(v["url"])
                self.assertIsNotNone(p)
                self.assertEqual(
                    (p.provider, p.ref, p.form_url, p.stage),
                    (v["provider"], v["ref"], v["formUrl"], v["stage"]),
                )
                self.assertEqual(f"{p.provider}:{p.company}/{p.job_id}", p.ref)

    def test_never_from_a_fragment_another_host_or_a_longer_path(self) -> None:
        for url in [*VECTORS["none"], None, ""]:
            with self.subTest(url):
                self.assertIsNone(ats.posting_of(url))

    def test_a_platform_only_recognized_by_the_app_is_not_a_posting_here(self) -> None:
        # Ashby, Workday… : reconnus pour l'étiquette, pas encore rattachables à un remplissage.
        for v in VECTORS["recognized"]:
            with self.subTest(v["url"]):
                self.assertIsNone(ats.posting_of(v["url"]))

    def test_the_reading_is_as_strict_as_the_browsers(self) -> None:
        # Constat n° 6 de la revue du 12/10 : Python lisait « jobs.lever.co » après un « @ »
        # précédé d'une barre oblique inversée (Chrome y voit evil.example), et acceptait une
        # lettre Unicode qui « vaut » un s en ignorant la casse.
        uuid = "e27af7ab-41fc-40c9-b31d-02c6cb1c505c"
        for url in (
            f"https://evil.example\\@jobs.lever.co/acme/{uuid}/apply",
            f"https://user:pw@jobs.lever.co/acme/{uuid}/apply",
            f"https://jobs.lever.co/acme\u017f/{uuid}/apply",
            f"https://jobs.lever.co./acme/{uuid}/apply",
        ):
            with self.subTest(url):
                self.assertIsNone(ats.posting_of(url))

    def test_a_form_hosted_by_the_employer_is_known_by_its_host_and_path(self) -> None:
        jane = "https://www.janestreet.com/join-jane-street/apply/8589868002/?gh_jid=8589868002"
        self.assertEqual(ats.hosted_greenhouse(jane), ("janestreet", "8589868002"))
        for url in (
            "https://www.janestreet.com/join-jane-street/apply/8589868002/?gh_jid=1",
            "https://janestreet.com.evil.example/join-jane-street/apply/8589868002/",
            "https://evil.example/join-jane-street/apply/8589868002/",
            "http://www.janestreet.com/join-jane-street/apply/8589868002/",
            "https://www.janestreet.com/join-jane-street/position/8589868002/",
        ):
            with self.subTest(url):
                self.assertIsNone(ats.hosted_greenhouse(url))

    def test_a_reference_gives_back_its_form(self) -> None:
        ref = VECTORS["postings"][0]["ref"]
        self.assertEqual(ats.posting_from_ref(ref).form_url, VECTORS["postings"][0]["formUrl"])
        for bad in ("lever:palantir", "lever:a/b", "pinterest/7001", "", None, 3):
            self.assertIsNone(ats.posting_from_ref(bad))


if __name__ == "__main__":
    unittest.main()
