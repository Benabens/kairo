"""Le score de repli (heuristique) reste conservateur : jamais la note maximale."""

from __future__ import annotations

import unittest

from rescore import summarize_movement
from scoring.llm import HEURISTIC_PREFIX, MOCK_CEILING, Scored, mock_score

PROFILE = {
    "keywords": ["machine learning", "research", "engineer", "software"],
    "core_keywords": ["quantitative"],
    "priority_companies": ["Jump Trading", "Neuralink"],
    "seniority_terms": ["Senior", "Staff", "Lead"],
    "locations": ["Paris", "France", "Singapore"],
}

# Tout ce qui rapporte des points : mots-clés, coeur ML, firme prioritaire,
# stage confirmé, zone cible — le cas qui saturait à 100 avant le plafond.
MAXIMAL = {
    "title": "Machine Learning Research Engineer Software Intern",
    "company": "Jump Trading",
    "location": "Singapore",
    "kind": "internship",
}


class MockCeilingTests(unittest.TestCase):
    def test_a_maximal_offer_never_reaches_the_top_tiers(self) -> None:
        sc = mock_score(MAXIMAL, PROFILE, [])
        self.assertEqual(sc.score, MOCK_CEILING)
        self.assertLess(sc.score, 80)  # jamais « Très bon » ni « Excellent »
        self.assertTrue(sc.reason.startswith(HEURISTIC_PREFIX))

    def test_ceiling_is_below_the_llm_reserved_tiers(self) -> None:
        self.assertLessEqual(MOCK_CEILING, 79)

    def test_ordering_is_preserved_under_the_ceiling(self) -> None:
        maximal = mock_score(MAXIMAL, PROFILE, []).score
        no_priority = mock_score(dict(MAXIMAL, company="Unknown"), PROFILE, []).score
        no_signal = mock_score(
            {"title": "Account Manager", "company": "Unknown", "location": "Lima", "kind": "job"},
            PROFILE, ["aucun-signal-tech"],
        ).score
        self.assertGreater(maximal, no_priority)
        self.assertGreater(no_priority, no_signal)
        self.assertGreaterEqual(no_signal, 0)

    def test_seniority_pulls_the_score_down_and_corrects_the_kind(self) -> None:
        sc = mock_score(dict(MAXIMAL, title="Senior Machine Learning Engineer"), PROFILE, [])
        self.assertLess(sc.score, mock_score(MAXIMAL, PROFILE, []).score)
        self.assertEqual(sc.kind, "job")


class MovementSummaryTests(unittest.TestCase):
    def test_none_when_nothing_had_a_score(self) -> None:
        examples = [({"id": "a", "score": None}, Scored(70, "ok", "job"))]
        self.assertIsNone(summarize_movement(examples))

    def test_counts_direction_heuristics_and_former_top(self) -> None:
        examples = [
            ({"score": 100, "score_reason": "[heuristique] x"}, Scored(92, "ok", "job")),
            ({"score": 100, "score_reason": "[heuristique] y"}, Scored(60, "ok", "job")),
            ({"score": 50, "score_reason": "vrai"}, Scored(50, "ok", "job")),
            ({"score": 40, "score_reason": "vrai"}, Scored(70, "ok", "job")),
            ({"score": None}, Scored(70, "ok", "job")),
        ]
        text = summarize_movement(examples)
        assert text is not None
        self.assertIn("Renotées : 4 (dont 2 heuristique(s))", text)
        self.assertIn("moyenne 72 → 68", text)
        self.assertIn("↑ 1 · ↓ 2 · = 1", text)
        self.assertIn("anciens 90+ : 2, dont 1 confirmé(s)", text)


if __name__ == "__main__":
    unittest.main()


class ContractCeilingTests(unittest.TestCase):
    """26/09 : un poste salarié (kind corrigé = job) ne dépasse jamais 49."""

    def test_job_is_capped_and_traced_internship_is_not(self) -> None:
        from scoring.llm import JOB_CEILING, Scored, apply_contract_ceiling

        job = apply_contract_ceiling(Scored(89, "Research Engineer, firme d'exception", "job"))
        self.assertEqual(job.score, JOB_CEILING)
        self.assertIn("poste salarié", job.reason)
        stage = apply_contract_ceiling(Scored(94, "stage Jane Street", "internship"))
        self.assertEqual(stage.score, 94)
        low = apply_contract_ceiling(Scored(30, "poste senior", "job"))
        self.assertEqual(low.reason, "poste senior")

    def test_parse_batch_applies_the_ceiling(self) -> None:
        from scoring.llm import parse_batch

        text = '[{"i":1,"score":88,"reason":"génial","kind":"job"}]'
        out = parse_batch(text, [{"kind": "job"}], {}, [[]])
        self.assertEqual(out[0].score, 49)
