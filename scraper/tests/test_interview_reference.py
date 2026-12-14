"""La Réponse de référence d'un exercice d'entretien (job `interview_reference`, migration 249).

Ce que le modèle lit (la question, jamais la réponse de la personne), ce que l'écran accepte de
lui, et le passage du worker : routage, quota vérifié avant l'appel, une réponse écrite pour la
demande servie, l'échec dit sur l'exercice. Le modèle est une doublure : aucun appel réel.
"""

from __future__ import annotations

import os
import unittest
from datetime import UTC, datetime
from unittest import mock

import interview_reference as ref
import llm_worker
from scoring import plans, routing
from tests.fakes import FakeDb
from tests.test_cv_sheet import FakeModel

OWNER = "owner@example.com"
EXT = "client@example.com"
ANSWER = (
    "I start from the **working set**: how many distinct keys are read in a window, "
    "then I check the hit rate."
)


def question(**kw) -> dict:
    return {
        "exercise_id": "ex-1",
        "requested_at": "2026-12-14T10:00:00+00:00",
        "company": "Acme",
        "role": "Platform intern",
        "interview_title": None,
        "interview_kind": "technical",
        "title": "How do you size a cache?",
        "format": "Question orale · Cache",
        "space": "technique",
        "statement": "« So, how do you size a cache? »",
        "rules": [],
        "signature": None,
        "starter_code": None,
        "oral_prompt": None,
        **kw,
    }


class PromptTests(unittest.TestCase):
    def test_the_question_and_its_context_are_given(self) -> None:
        prompt = ref.user_prompt(question(signature="def size(keys):", rules=["O(n)"]))
        for part in (
            "Acme",
            "Platform intern",
            "entretien technique",
            "question technique",
            "How do you size a cache?",
            "def size(keys):",
            "- O(n)",
        ):
            self.assertIn(part, prompt)

    def test_a_long_statement_is_bounded(self) -> None:
        prompt = ref.user_prompt(question(statement="x" * 50000, starter_code="y" * 50000))
        self.assertLess(len(prompt), 16000)


class CleanTests(unittest.TestCase):
    def test_headings_links_and_tags_go_code_stays(self) -> None:
        raw = (
            "## Approach\nUse a [heap](https://evil.example) <b>here</b>.\n\n"
            "```python\n# a heading? no\nif a <b> c: pass\n```"
        )
        self.assertEqual(
            ref.clean(raw),
            "**Approach**\nUse a heap here.\n\n```python\n# a heading? no\nif a <b> c: pass\n```",
        )

    def test_an_empty_or_cut_answer_is_refused(self) -> None:
        for raw in ("", "Ok.", "The approach is simple:\n```python\ndef f():", "x" * 12001):
            with self.assertRaises(ValueError):
                ref.clean(raw)


class JobTests(unittest.TestCase):
    def setUp(self) -> None:
        env = {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "50", "KAIRO_REFERENCE_PUBLIC": ""}
        patch = mock.patch.dict(os.environ, env)
        patch.start()
        self.addCleanup(patch.stop)
        self.store = {
            "kairo_users": [{"id": "u0", "email": OWNER}, {"id": "u1", "email": EXT}],
            "subscription": [{"user_id": "u1", "plan": "pro", "status": "active", "limits": None}],
            "llm_quota": [],
            "llm_usage": [],
            "llm_job": [],
            "interview_reference": [],
        }
        self.db = FakeDb(self.store)
        self.questions: dict[str, dict] = {}
        self.db.rpcs = {"interview_reference_work": self._work}
        self.logs: list[str] = []

    def _work(self, params: dict) -> list[dict]:
        rows = [
            r
            for r in self.store["interview_reference"]
            if r["user_id"] == params["p_user"] and r["status"] == "queued"
        ]
        rows.sort(key=lambda r: r["requested_at"])
        return [
            self.questions[r["exercise_id"]] | {"requested_at": r["requested_at"]}
            for r in rows[: params["p_limit"]]
        ]

    def _ask(self, *ids: str, user: str = "u1", **kw) -> None:
        for i, ex in enumerate(ids):
            self.questions[ex] = question(exercise_id=ex)
            self.store["interview_reference"].append(
                {
                    "exercise_id": ex,
                    "user_id": user,
                    "status": "queued",
                    "body": None,
                    "error": None,
                    "requested_at": f"2026-12-14T10:00:0{i}+00:00",
                    **kw,
                }
            )

    def _run(self, model: FakeModel, *, user: str = "u1", **kw) -> str:
        backend = routing.SDK if model.billed else routing.CLI
        job = {
            "id": "job-0001",
            "user_id": user,
            "kind": ref.KIND,
            "payload": {},
            "backend": backend,
            "status": "queued",
            "attempts": 0,
            "created_at": datetime.now(UTC).isoformat(),
        }
        self.store["llm_job"] = [job]
        route = routing.Route(OWNER if user == "u0" else EXT, backend, model, [])
        with mock.patch.object(routing, "resolve_for_user", return_value=route):
            if kw:
                return llm_worker.run_interview_reference_job(
                    self.db, job, backend, log=self.logs.append, **kw
                )
            return llm_worker.run_job(self.db, job, backend, log=self.logs.append)

    def _row(self, ex: str) -> dict:
        return next(r for r in self.store["interview_reference"] if r["exercise_id"] == ex)

    def test_each_answer_is_written_and_counted_once(self) -> None:
        self._ask("ex-1", "ex-2")
        self.assertEqual(self._run(FakeModel(ANSWER, billed=True)), "done")
        for ex in ("ex-1", "ex-2"):
            row = self._row(ex)
            self.assertEqual((row["status"], row["body"]), ("ready", ANSWER))
            self.assertEqual(row["model"], "claude-haiku-5-5")
        self.assertEqual(
            [(u["kind"], u["items"]) for u in self.store["llm_usage"]], [(ref.KIND, 1)] * 2
        )
        self.assertFalse(any("cache" in line for line in self.logs))

    def test_the_owner_goes_through_the_subscription_never_billed(self) -> None:
        self._ask("ex-1", user="u0")
        self.assertEqual(self._run(FakeModel(ANSWER, billed=False), user="u0"), "done")
        self.assertEqual(self._row("ex-1")["status"], "ready")
        self.assertEqual(self.store["llm_usage"], [])

    def test_without_a_subscription_nothing_is_called(self) -> None:
        self._ask("ex-1")
        self.store["subscription"] = []
        model = FakeModel(ANSWER, billed=True)
        self._run(model)
        self.assertEqual(model.seen, [])
        self.assertEqual(
            (self._row("ex-1")["status"], self._row("ex-1")["error"]), ("failed", "paywall")
        )

    def test_the_month_quota_stops_before_the_call_and_says_when_it_resumes(self) -> None:
        self._ask("ex-1")
        today = datetime.now(UTC).isoformat()
        used = {
            "user_id": "u1",
            "kind": ref.KIND,
            "items": 1,
            "cost_usd": 0.0001,
            "created_at": today,
        }
        self.store["llm_usage"] += [used] * plans.LIMITS[plans.PRO][
            "interview_references_per_month"
        ]
        model = FakeModel(ANSWER, billed=True)
        self._run(model)
        self.assertEqual(model.seen, [])
        self.assertEqual(self._row("ex-1")["error"], "quota")
        self.assertIsNotNone(self._row("ex-1")["retry_at"])

    def test_the_switch_closes_it_for_public_accounts_only(self) -> None:
        self._ask("ex-1")
        self._ask("ex-2", user="u0")
        with mock.patch.dict(os.environ, {"KAIRO_REFERENCE_PUBLIC": "0"}):
            self._run(FakeModel(ANSWER, billed=True))
            self._run(FakeModel(ANSWER, billed=False), user="u0")
        self.assertEqual(self._row("ex-1")["error"], "closed")
        self.assertEqual(self._row("ex-2")["status"], "ready")

    def test_a_failed_new_version_keeps_the_previous_answer(self) -> None:
        self._ask("ex-1", body="L'ancienne réponse")
        self._run(FakeModel("Ok.", billed=True))
        row = self._row("ex-1")
        self.assertEqual(
            (row["status"], row["error"], row["body"]), ("failed", "error", "L'ancienne réponse")
        )

    def test_asked_again_during_the_call_it_stays_queued(self) -> None:
        self._ask("ex-1")
        row = self._row("ex-1")

        class Slow(FakeModel):
            def _call(self, *args):  # noqa: ANN002
                row["requested_at"] = "2026-12-14T11:00:00+00:00"
                return super()._call(*args)

        self.assertEqual(self._run(Slow(ANSWER, billed=True), max_answers=1), "queued")
        self.assertEqual((row["status"], row["body"]), ("queued", None))

    def test_a_pass_is_bounded_and_the_job_comes_back(self) -> None:
        self._ask("ex-1", "ex-2", "ex-3")
        self.assertEqual(self._run(FakeModel(ANSWER, billed=True), max_answers=2), "queued")
        self.assertEqual(self._row("ex-3")["status"], "queued")

    def test_a_broken_model_stops_after_a_few_failures(self) -> None:
        self._ask("ex-1", "ex-2", "ex-3", "ex-4")
        model = FakeModel(billed=True, fail=RuntimeError("down"))
        self.assertEqual(self._run(model), "done")
        self.assertEqual(len(model.seen), llm_worker.REFERENCE_MAX_FAILURES)
        self.assertTrue(all(r["error"] == "error" for r in self.store["interview_reference"]))

    def test_a_job_sent_to_the_wrong_worker_is_refused(self) -> None:
        self._ask("ex-1", user="u0")
        model = FakeModel(ANSWER, billed=True)
        self.assertEqual(self._run(model, user="u0"), "failed")
        self.assertEqual(model.seen, [])


class PlanTests(unittest.TestCase):
    def test_the_kind_has_its_own_quota_and_estimate(self) -> None:
        self.assertEqual(plans.QUOTA_BY_KIND[ref.KIND], ("interview_references_per_month", "month"))
        self.assertGreater(plans.estimate_usd(ref.KIND, 1), 0)

    def test_the_model_is_never_named_in_the_module(self) -> None:
        with open(ref.__file__, encoding="utf-8") as fh:
            self.assertNotIn("claude-", fh.read())


if __name__ == "__main__":
    unittest.main()
