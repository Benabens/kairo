"""Boucle de rattrapage (rescore.py) : lots, reprise, aucun score inventé."""

from __future__ import annotations

import unittest

import rescore
from rescore import WriteError, make_writer, plan_rescore, score_rows
from scoring import llm, ranking
from scoring.llm import Scored, parse_batch

# Profil sans rien de déclaré : la note d'intérêt est écrite telle quelle.
NEUTRAL = ranking.Ranker.from_profile(None)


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


class WriterTests(unittest.TestCase):
    class _Client:
        """Fausses chaînes table().update().eq().execute() (catalogue) et
        table().upsert().execute() (lecture du compte) qui échouent `fails` fois."""

        kairo_user_id = "ben"

        def __init__(self, fails: int, owner: bool = True) -> None:
            self.fails = fails
            self.calls = 0
            self.kairo_is_owner = owner
            self.written: dict[str, list] = {}
            self._table = ""

        def table(self, name):
            self._table = name
            return self

        def update(self, payload, **_options):
            self.written.setdefault(self._table, []).append(payload)
            return self

        def upsert(self, payload, on_conflict="", **_options):
            self.written.setdefault(self._table, []).extend(payload)
            return self

        def eq(self, _col, _val):
            return self

        def execute(self):
            self.calls += 1
            if self.calls <= self.fails:
                raise TimeoutError("read timed out")
            return self

    def setUp(self) -> None:
        self._backoff = rescore._WRITE_BACKOFF
        rescore._WRITE_BACKOFF = 0.0

    def tearDown(self) -> None:
        rescore._WRITE_BACKOFF = self._backoff

    def test_transient_failure_is_retried(self) -> None:
        client = self._Client(fails=2)
        write = make_writer(client, "v1", NEUTRAL)
        write({"id": "x", "kind": "job"}, Scored(70, "ok", "internship"))
        self.assertEqual(client.calls, 4)  # 2 échecs, puis le catalogue et la lecture
        # Le kind corrigé et son espace : des faits de l'annonce, au catalogue.
        self.assertEqual(
            client.written["opportunity"][-1], {"kind": "internship", "space": "internship"}
        )
        # La note : la lecture du compte pour lequel le client agit.
        self.assertEqual(
            client.written["opportunity_user"][-1],
            {"user_id": "ben", "opportunity_id": "x", "score": 70, "score_reason": "ok",
             "base_score": 70, "base_reason": "ok", "rank_version": NEUTRAL.version,
             "rank_flags": [], "score_version": "v1"},
        )

    def test_another_account_scoring_never_corrects_the_shared_catalogue(self) -> None:
        client = self._Client(fails=0, owner=False)
        write = make_writer(client, "v1", NEUTRAL)
        write({"id": "x", "kind": "job"}, Scored(70, "ok", "internship"))
        self.assertNotIn("opportunity", client.written)
        self.assertEqual(client.written["opportunity_user"][-1]["score"], 70)

    def test_persistent_failure_raises_write_error(self) -> None:
        client = self._Client(fails=99)
        with self.assertRaises(WriteError):
            make_writer(client, "v1", NEUTRAL)({"id": "x", "kind": "job"}, Scored(70, "ok", "job"))
        self.assertEqual(client.calls, rescore._WRITE_RETRIES)

    def test_loop_survives_write_errors_and_stops_when_db_is_down(self) -> None:
        def broken(_row, _sc):
            raise WriteError("boom")

        client = _ScriptedClient(["ok"] * 5)
        report = score_rows(
            _rows("u", 10), {}, client, broken, batch_size=2, max_failures=3,
            log=lambda _m: None,
        )
        self.assertEqual(report.scored, 0)
        self.assertEqual(report.write_failures, 6)  # 3 lots × 2 offres, puis arrêt
        self.assertTrue(report.stopped_early)


class ParseBatchMissingTests(unittest.TestCase):
    OFFERS = [{"title": "A", "kind": "job"}, {"title": "B", "kind": "job"}]

    def test_missing_entry_is_none_when_no_fallback_allowed(self) -> None:
        text = '[{"i":1,"score":77,"reason":"ok","kind":"internship"}]'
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
                return '[{"i":1,"score":66,"reason":"r","kind":"internship"}]', 0.0, 1, 1

        c = Flaky()
        c.retries = 1
        c.auto_degrade = False
        out = c.score_batch({}, [{"title": "A", "kind": "job"}], [[]])
        self.assertEqual(out[0].score, 66)  # type: ignore[union-attr]
        self.assertEqual(c.attempts, 2)
        self.assertEqual(c.stats.errors, ["RuntimeError: boom"])


if __name__ == "__main__":
    unittest.main()
