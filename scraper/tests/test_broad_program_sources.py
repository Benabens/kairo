from __future__ import annotations

import unittest

from sources.confs_tech import ConfsTechSource
from sources.devpost import DevpostSource


class BroadProgramSourceTests(unittest.TestCase):
    def test_devpost_keeps_cyber_fintech_and_cloud_not_cooking(self) -> None:
        rows = DevpostSource()._items([
            {"title": "Global Cybersecurity Challenge", "themes": []},
            {"title": "Fintech & Blockchain Builders", "themes": []},
            {"title": "Cloud Developer Hack", "themes": []},
            {"title": "International Cooking Contest", "themes": []},
        ])
        self.assertEqual(
            [row.title for row in rows],
            [
                "Global Cybersecurity Challenge",
                "Fintech & Blockchain Builders",
                "Cloud Developer Hack",
            ],
        )

    def test_conference_topics_are_broad_but_general_stays_filtered(self) -> None:
        source = ConfsTechSource()
        seen: set[tuple[str, str]] = set()
        security = source._items(
            [{"name": "Offensive Summit", "startDate": "2027-01-10"}],
            "security",
            "2026-01-01",
            seen,
        )
        general = source._items(
            [
                {"name": "Cloud Systems World", "startDate": "2027-02-10"},
                {"name": "Marketing Leaders", "startDate": "2027-03-10"},
            ],
            "general",
            "2026-01-01",
            seen,
        )
        self.assertEqual([row.title for row in security], ["Offensive Summit"])
        self.assertEqual([row.title for row in general], ["Cloud Systems World"])


if __name__ == "__main__":
    unittest.main()
