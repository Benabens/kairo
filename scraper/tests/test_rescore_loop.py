"""Boucle de rattrapage (rescore.py) : lots, reprise, aucun score inventé."""

from __future__ import annotations

import unittest

from rescore import plan_rescore, score_rows
from scoring import llm
from scoring.llm import Scored, parse_batch


def _rows(prefix: str, n: int) -> list[dict]:
    return [{"id": f"{prefix}{i}", "title": f"Role {i}", "kind": "job"} for i in range(n)]


class _ScriptedClient(llm.LLMClient):
    """Backend simulé : `script[i]` décrit le i-ème lot ('ok', 'fail', 'partial')."""

    mode = "scripté"

    def __init__(self, script: list[str]) -> None:
        super().__init__("test", failure_mode="none")
        self.script = script
        self.calls = 0

    def score_batch(self, profile, offers, flags):  # type: ignore[override]
        outcome = self.script[self.calls] if self.calls < len(self.script) else "ok"
        self.calls += 1
        if outcome == "fail":
            return [None] * len(offers)
        if outcome == "mock":
            return [Scored(50, "[heuristique] pertinence moyenne", "job") for _ in offers]
        out: list[Scored | None] = [Scored(80, "ok", "job") for _ in offers]
        if outcome == "partial":
            out[0] = None
        return out


class RescoreLoopTests(unittest.TestCase):
    def _run(self, script: list[str], n: int, **kw) -> tuple[list[str], object]:
        written: list[str] = []
        client = _ScriptedClient(script)
        report = score_rows(
            _rows("u", n), {}, client,
            lambda row, sc: written.append(row["id"]),
            batch_size=2, log=lambda _m: None, **kw,
        )
        return written, report

    def test_writes_only_real_scores(self) -> None:
        written, report = self._run(["ok", "partial", "fail"], 6)
        # lot 1 : 2 notées ; lot 2 : 1 notée (l'autre absente) ; lot 3 : échec.
        self.assertEqual(written, ["u0", "u1", "u3"])
        self.assertEqual(report.scored, 3)
        self.assertEqual(report.failed_batches, 1)
        self.assertEqual(report.left_unscored, 1)
        self.assertFalse(report.stopped_early)

    def test_heuristic_scores_are_never_written(self) -> None:
        written, report = self._run(["mock"], 2)
        self.assertEqual(written, [])
        self.assertEqual(report.failed_batches, 1)

    def test_stops_after_consecutive_failures(self) -> None:
        written, report = self._run(["fail", "fail", "fail", "ok"], 8, max_failures=3)
        self.assertEqual(written, [])
        self.assertTrue(report.stopped_early)
        self.assertEqual(report.batches, 3)  # le 4e lot n'est jamais tenté

    def test_a_success_resets_the_failure_streak(self) -> None:
        script = ["fail", "fail", "ok", "fail", "fail", "ok"]
        written, report = self._run(script, 12, max_failures=3)
        self.assertEqual(written, ["u4", "u5", "u10", "u11"])
        self.assertFalse(report.stopped_early)

    def test_parallel_waves_write_every_batch(self) -> None:
        written, report = self._run(["ok"] * 5, 10, workers=3)
        self.assertEqual(sorted(written), [f"u{i}" for i in range(10)])
        self.assertEqual(report.batches, 5)

    def test_plan_never_sends_the_same_row_twice(self) -> None:
        rows, _ = plan_rescore(_rows("x", 3), _rows("x", 3), 0, 100, False)
        self.assertEqual([r["id"] for r in rows], ["x0", "x1", "x2"])


class ParseBatchMissingTests(unittest.TestCase):
    OFFERS = [{"title": "A", "kind": "job"}, {"title": "B", "kind": "job"}]

    def test_missing_entry_is_none_when_no_fallback_allowed(self) -> None:
        text = '[{"i":1,"score":77,"reason":"ok","kind":"job"}]'
        out = parse_batch(text, self.OFFERS, {}, [[], []], on_missing="none")
        self.assertEqual(out[0].score, 77)  # type: ignore[union-attr]
        self.assertIsNone(out[1])

    def test_unreadable_score_is_none_when_no_fallback_allowed(self) -> None:
        text = '[{"i":1,"score":"n/a"},{"i":2,"score":12,"reason":"x","kind":"job"}]'
        out = parse_batch(text, self.OFFERS, {}, [[], []], on_missing="none")
        self.assertIsNone(out[0])
        self.assertEqual(out[1].score, 12)  # type: ignore[union-attr]

    def test_default_keeps_the_local_heuristic_fallback(self) -> None:
        out = parse_batch("[]", self.OFFERS, {}, [[], []])
        self.assertTrue(all(o is not None and o.reason.startswith("[heuristique]") for o in out))


class ClientRetryTests(unittest.TestCase):
    def test_one_retry_then_none_without_degrading(self) -> None:
        class Flaky(llm.LLMClient):
            def __init__(self) -> None:
                super().__init__("m", failure_mode="none")
                self.attempts = 0

            def _complete(self, system, user, max_out):
                self.attempts += 1
                if self.attempts < 2:
                    raise RuntimeError("boom")
                return '[{"i":1,"score":66,"reason":"r","kind":"job"}]', 0.0, 1, 1

        c = Flaky()
        c.retries = 1
        c.auto_degrade = False
        out = c.score_batch({}, [{"title": "A", "kind": "job"}], [[]])
        self.assertEqual(out[0].score, 66)  # type: ignore[union-attr]
        self.assertEqual(c.attempts, 2)
        self.assertEqual(c.stats.errors, ["RuntimeError: boom"])


if __name__ == "__main__":
    unittest.main()
