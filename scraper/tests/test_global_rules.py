from __future__ import annotations

import unittest
from pathlib import Path

import yaml

from scoring.llm import mock_score
from scoring.rules import DROP, apply_rules


class GlobalProfileRulesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        profile_path = Path(__file__).resolve().parents[1] / "profile.yaml"
        cls.profile = yaml.safe_load(profile_path.read_text(encoding="utf-8"))

    def test_priority_markets_are_not_dropped(self) -> None:
        for location in (
            "Tel Aviv, Israel",
            "Bengaluru, India",
            "Shanghai, China",
            "Hong Kong",
            "Singapore",
        ):
            with self.subTest(location=location):
                result = apply_rules(
                    {
                        "title": "Machine Learning Intern",
                        "company": "Acme",
                        "location": location,
                        "kind": "internship",
                    },
                    self.profile,
                )
                self.assertNotEqual(result.action, DROP)

    def test_unlisted_country_is_collected_before_scoring(self) -> None:
        result = apply_rules(
            {
                "title": "Software Engineer Intern",
                "company": "Acme",
                "location": "Nairobi, Kenya",
                "kind": "internship",
            },
            self.profile,
        )
        self.assertNotEqual(result.action, DROP)

    def test_adjacent_technical_domains_have_positive_signals(self) -> None:
        for title in (
            "Quantitative Researcher Intern",
            "Product Security Engineer",
            "Data Platform Engineer",
            "Robotics Software Engineer",
            "Financial Engineering Graduate",
        ):
            with self.subTest(title=title):
                result = apply_rules(
                    {
                        "title": title,
                        "company": "Top Firm",
                        "location": "Singapore",
                        "kind": "internship" if "Intern" in title else "job",
                    },
                    self.profile,
                )
                self.assertNotIn("aucun-signal-tech", result.flags)

    def test_priority_company_is_a_bonus_but_not_a_domain_substitute(self) -> None:
        priority = {
            "title": "Product Engineer Intern",
            "company": "OpenAI",
            "location": "San Francisco, USA",
            "kind": "internship",
        }
        ordinary = dict(priority, company="Unknown Startup")

        result = apply_rules(priority, self.profile)
        self.assertIn("company:priority", result.flags)
        priority_score = mock_score(priority, self.profile, result.flags).score
        ordinary_result = apply_rules(ordinary, self.profile)
        ordinary_score = mock_score(ordinary, self.profile, ordinary_result.flags).score
        self.assertGreater(priority_score, ordinary_score)

        non_technical = dict(priority, title="Account Manager")
        non_technical_result = apply_rules(non_technical, self.profile)
        self.assertEqual(non_technical_result.action, DROP)

    def test_explicit_seniority_is_kept_in_data_but_skips_llm(self) -> None:
        senior = {
            "title": "Staff Security Engineer",
            "company": "OpenAI",
            "location": "San Francisco, USA",
            "kind": "job",
        }
        result = apply_rules(senior, self.profile)
        self.assertEqual(result.action, DROP)
        self.assertIn("séniorité:inaccessible", result.flags)

        unusual_but_early = dict(senior, title="Senior Software Engineer Intern")
        early_result = apply_rules(unusual_but_early, self.profile)
        self.assertNotEqual(early_result.action, DROP)


if __name__ == "__main__":
    unittest.main()
