"""Plafond de coût LLM du rattrapage / re-scoring — BLOC 3."""

from __future__ import annotations

import unittest

from rescore import estimate_cost_usd, plan_rescore


def _rows(prefix: str, n: int) -> list[dict]:
    return [{"id": f"{prefix}{i}"} for i in range(n)]


class RescoreBudgetTests(unittest.TestCase):
    def test_unscored_first_then_stale_capped(self) -> None:
        rows, notes = plan_rescore(_rows("u", 3), _rows("s", 900), 400, 100, False)
        self.assertEqual([r["id"] for r in rows[:3]], ["u0", "u1", "u2"])
        self.assertEqual(len(rows), 103)
        self.assertTrue(any("--confirm-mass-rescore" in n for n in notes))

    def test_confirmation_lifts_the_stale_cap(self) -> None:
        rows, notes = plan_rescore([], _rows("s", 900), 400, 100, True)
        self.assertEqual(len(rows), 900)
        self.assertEqual(notes, [])

    def test_unscored_cap_defers_the_rest(self) -> None:
        rows, notes = plan_rescore(_rows("u", 500), [], 400, 100, False)
        self.assertEqual(len(rows), 400)
        self.assertTrue(notes)

    def test_zero_means_unlimited_for_unscored(self) -> None:
        rows, _ = plan_rescore(_rows("u", 500), [], 0, 100, False)
        self.assertEqual(len(rows), 500)

    def test_cost_estimate_is_positive_and_linear(self) -> None:
        self.assertGreater(estimate_cost_usd(900, "claude-haiku-4-5"), 0)
        self.assertAlmostEqual(
            estimate_cost_usd(200, "claude-haiku-4-5") * 2,
            estimate_cost_usd(400, "claude-haiku-4-5"),
        )


if __name__ == "__main__":
    unittest.main()
