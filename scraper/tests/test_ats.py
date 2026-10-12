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

    def test_a_reference_gives_back_its_form(self) -> None:
        ref = VECTORS["postings"][0]["ref"]
        self.assertEqual(ats.posting_from_ref(ref).form_url, VECTORS["postings"][0]["formUrl"])
        for bad in ("lever:palantir", "lever:a/b", "pinterest/7001", "", None, 3):
            self.assertIsNone(ats.posting_from_ref(bad))


if __name__ == "__main__":
    unittest.main()
