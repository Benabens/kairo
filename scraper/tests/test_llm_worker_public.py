"""Worker `sdk` du lancement public : notation du compte seulement, budget décidé par le
worker, lot en cours = main rendue, jobs orphelins remis en file, notation du jour des
comptes actifs, arrêt propre. Aucun appel réel, aucun sous-processus réel."""

from __future__ import annotations

import os
import threading
import unittest
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

import llm_worker
from scoring import llm, plans, routing
from tests.fakes import OWNER, FakeDb

EXT = "client@example.com"


def iso(dt: datetime) -> str:
    return dt.isoformat()


class SdkJobTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = TemporaryDirectory()
        self.patches = [
            mock.patch.dict(os.environ, {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "50"}),
            mock.patch.object(llm_worker, "USAGE_DIR", Path(self.tmp.name)),
        ]
        for p in self.patches:
            p.start()
        self.store = {
            "kairo_users": [{"id": "u1", "email": EXT}, {"id": "u0", "email": OWNER}],
            "subscription": [{"user_id": "u1", "plan": "pro", "status": "active", "limits": None}],
            "llm_quota": [],
            "llm_usage": [],
            "llm_job": [],
        }
        self.db = FakeDb(self.store)

    def tearDown(self) -> None:
        for p in reversed(self.patches):
            p.stop()
        self.tmp.cleanup()

    def _job(self, kind: str = "rescore", payload: dict | None = None, **extra) -> dict:
        job = {
            "id": f"job-{len(self.store['llm_job'])}",
            "user_id": "u1",
            "kind": kind,
            "payload": payload or {},
            "backend": routing.SDK,
            "status": "queued",
            "attempts": 0,
            **extra,
        }
        self.store["llm_job"].append(job)
        return job

    def _run(self, job: dict, rc: int = 0) -> tuple[str, list]:
        calls: list = []

        def fake_run(cmd, **kw):
            calls.append((list(cmd), dict(kw.get("env") or {})))
            return mock.Mock(returncode=rc, stdout="", stderr="")

        billed = mock.Mock(spec=llm.SDKClient)
        billed.billed = True
        with (
            mock.patch.object(
                routing,
                "resolve_for_user",
                return_value=routing.Route(EXT, routing.SDK, billed, []),
            ),
            mock.patch.object(llm_worker.subprocess, "run", side_effect=fake_run),
        ):
            status = llm_worker.run_job(self.db, job, routing.SDK, log=lambda _m: None)
        return status, calls

    def test_first_scoring_of_an_account_is_the_onboarding_allowance_in_direct_calls(self) -> None:
        # Le compte écrit le payload : une limite énorme n'a aucun effet.
        status, calls = self._run(self._job(payload={"limit": 100000}))
        cmd, env = calls[0]
        self.assertEqual(status, "done")
        self.assertEqual(
            cmd[1:6], ["account_score.py", "--limit", "300", "--usage-kind", "onboarding"]
        )
        self.assertEqual(env["KAIRO_LLM_BATCH_MODE"], "0")
        self.assertEqual(env["KAIRO_USER_EMAIL"], EXT)

    def test_then_the_daily_quota_minus_what_was_used_today_in_batches(self) -> None:
        today = datetime.now(UTC).replace(hour=0, minute=0, second=1, microsecond=0)
        self.store["subscription"][:] = [
            {"user_id": "u1", "plan": "pro", "status": "trialing", "limits": None}
        ]
        self.store["llm_usage"] += [
            {
                "id": "a",
                "user_id": "u1",
                "kind": "onboarding",
                "items": 300,
                "cost_usd": 0.18,
                "created_at": iso(today),
            },
            {
                "id": "b",
                "user_id": "u1",
                "kind": "score",
                "items": 30,
                "cost_usd": 0.01,
                "created_at": iso(today),
            },
        ]
        _status, calls = self._run(self._job())
        cmd, env = calls[0]
        self.assertEqual(cmd[1:6], ["account_score.py", "--limit", "120", "--usage-kind", "score"])
        self.assertEqual(env["KAIRO_LLM_BATCH_MODE"], "1")
        self.assertEqual(env["KAIRO_BATCH_MAX_WAIT_S"], "45")

    def test_daily_quota_spent_means_no_call_and_a_retry_tomorrow(self) -> None:
        today = datetime.now(UTC).replace(hour=0, minute=0, second=1, microsecond=0)
        self.store["llm_usage"].append(
            {
                "id": "a",
                "user_id": "u1",
                "kind": "score",
                "items": plans.LIMITS[plans.PRO]["llm_scores_per_day"],
                "cost_usd": 0.01,
                "created_at": iso(today),
            }
        )
        job = self._job()
        status, calls = self._run(job)
        self.assertEqual((status, calls), ("waiting", []))
        self.assertEqual(datetime.fromisoformat(job["run_after"]), routing.next_period_start("day"))

    def test_without_a_subscription_the_job_stops_without_any_call(self) -> None:
        self.store["subscription"].clear()
        job = self._job()
        status, calls = self._run(job)
        # Rien à attendre (pas de reprise demain) : il faut s'abonner.
        self.assertEqual((status, calls, job["status"]), ("failed", [], "failed"))
        self.assertIn("abonnement", job["last_error"])

    def test_owner_profile_scripts_never_run_for_another_account(self) -> None:
        for kind in ("score", "deadlines", "apply_plan"):
            job = self._job(kind)
            status, calls = self._run(job)
            self.assertEqual((status, calls), ("failed", []), kind)
            self.assertIn("réservé au propriétaire", job["last_error"])

    def test_a_pending_batch_hands_back_without_burning_an_attempt(self) -> None:
        self.store["llm_usage"].append(
            {
                "id": "a",
                "user_id": "u1",
                "kind": "onboarding",
                "items": 40,
                "cost_usd": 0.02,
                "created_at": "2026-01-01T00:00:00+00:00",
            }
        )
        job = self._job(attempts=2)
        status, _calls = self._run(job, rc=llm_worker.EX_PENDING)
        self.assertEqual((status, job["status"], job["attempts"]), ("waiting", "waiting", 2))
        self.assertIsNone(job["last_error"])
        wait = datetime.fromisoformat(job["run_after"]) - datetime.now(UTC)
        self.assertLess(wait, timedelta(minutes=llm_worker.PENDING_RETRY_MIN, seconds=5))

    def test_a_pass_cut_by_a_redeploy_is_requeued_at_once(self) -> None:
        job = self._job(attempts=1)
        llm_worker.STOP.set()
        try:
            status, _calls = self._run(job, rc=-15)
        finally:
            llm_worker.STOP.clear()
        self.assertEqual((status, job["status"], job["attempts"]), ("waiting", "waiting", 1))
        self.assertLessEqual(datetime.fromisoformat(job["run_after"]), datetime.now(UTC))


class LoopTests(unittest.TestCase):
    def setUp(self) -> None:
        self.env = mock.patch.dict(os.environ, {"ALLOWED_EMAIL": OWNER})
        self.env.start()

    def tearDown(self) -> None:
        self.env.stop()

    def test_a_job_left_running_by_a_dead_worker_goes_back_to_the_queue(self) -> None:
        now = datetime.now(UTC)
        jobs = [
            {
                "id": "old",
                "backend": "sdk",
                "status": "running",
                "started_at": iso(now - timedelta(hours=8)),
                "batch": {"batch_id": "b1"},
            },
            {
                "id": "live",
                "backend": "sdk",
                "status": "running",
                "started_at": iso(now - timedelta(minutes=5)),
            },
            {
                "id": "ben",
                "backend": "claude-cli",
                "status": "running",
                "started_at": iso(now - timedelta(hours=8)),
            },
        ]
        n = llm_worker.requeue_stale(FakeDb({"llm_job": jobs}), "sdk", log=lambda _m: None)
        self.assertEqual(n, 1)
        self.assertEqual([j["status"] for j in jobs], ["waiting", "running", "running"])
        self.assertEqual(jobs[0]["batch"], {"batch_id": "b1"})  # le lot payé reste reprenable

    def test_daily_scoring_is_for_onboarded_subscribers_never_the_owner(self) -> None:
        now = datetime.now(UTC)
        recent, old = iso(now - timedelta(days=2)), iso(now - timedelta(days=45))
        db = FakeDb(
            {
                "kairo_user_activity": [
                    {"id": "owner", "email": OWNER, "last_sign_in_at": recent},
                    {"id": "free-active", "email": "a@x.io", "last_sign_in_at": recent},
                    {"id": "free-asleep", "email": "b@x.io", "last_sign_in_at": old},
                    {"id": "pro-asleep", "email": "c@x.io", "last_sign_in_at": old},
                    {"id": "not-onboarded", "email": "d@x.io", "last_sign_in_at": recent},
                    {"id": "pro-canceled", "email": "e@x.io", "last_sign_in_at": old},
                ],
                "profile": [
                    {"user_id": u, "onboarded_at": recent}
                    for u in ("owner", "free-active", "free-asleep", "pro-asleep", "pro-canceled")
                ]
                + [{"user_id": "not-onboarded", "onboarded_at": None}],
                "subscription": [
                    {"user_id": "pro-asleep", "plan": "pro", "status": "active"},
                    {"user_id": "pro-canceled", "plan": "pro", "status": "canceled"},
                ],
                "llm_job": [],
            }
        )
        # Plus de plan gratuit : un compte sans abonnement, même connecté hier, n'est plus noté.
        self.assertEqual(llm_worker.enqueue_daily(db, log=lambda _m: None), 1)
        jobs = db.store["llm_job"]
        self.assertEqual([j["user_id"] for j in jobs], ["pro-asleep"])
        self.assertTrue(all(j["backend"] == "sdk" and j["kind"] == "rescore" for j in jobs))

    def _accounts_db(self, error: str):
        recent = iso(datetime.now(UTC))
        db = FakeDb(
            {
                "kairo_user_activity": [{"id": "a", "email": "a@x.io", "last_sign_in_at": recent}],
                "profile": [{"user_id": "a", "onboarded_at": recent}],
                "subscription": [{"user_id": "a", "plan": "pro", "status": "active"}],
                "llm_job": [],
            }
        )
        real = db.table

        def table(name):
            t = real(name)
            if name == "llm_job":
                t.insert = mock.Mock(side_effect=RuntimeError(error))
            return t

        db.table = table
        return db

    def test_an_already_open_job_is_not_an_error_but_a_real_failure_is_retried(self) -> None:
        dup = 'duplicate key value violates unique constraint "llm_job_one_open" (23505)'
        self.assertEqual(llm_worker.enqueue_daily(self._accounts_db(dup), log=lambda _m: None), 0)
        with self.assertRaises(RuntimeError):
            llm_worker.enqueue_daily(self._accounts_db("connection reset"), log=lambda _m: None)

    def test_orphans_are_swept_again_while_the_loop_runs(self) -> None:
        stop = threading.Event()
        sweeps: list[int] = []

        def pick(*_a, **_k):
            if len(sweeps) >= 2:
                stop.set()
            return []

        with (
            mock.patch.object(llm_worker, "STALE_SWEEP_MIN", 0),
            mock.patch.object(llm_worker, "pick_jobs", side_effect=pick),
            mock.patch.object(
                llm_worker, "requeue_stale", side_effect=lambda *a, **k: sweeps.append(1)
            ),
            mock.patch.object(llm_worker, "enqueue_daily", return_value=0),
        ):
            llm_worker.serve(
                mock.Mock(), "sdk", interval=0, limit=5, stop=stop, log=lambda _m: None
            )
        self.assertGreaterEqual(len(sweeps), 2)

    def test_loop_survives_a_database_error_and_stops_on_request(self) -> None:
        stop = threading.Event()
        passes: list[int] = []

        def pick(*_a, **_k):
            passes.append(1)
            if len(passes) == 1:
                raise ConnectionError("base injoignable")
            stop.set()
            return []

        with (
            mock.patch.object(llm_worker, "pick_jobs", side_effect=pick),
            mock.patch.object(llm_worker, "requeue_stale", return_value=0),
            mock.patch.object(llm_worker, "enqueue_daily", return_value=0),
        ):
            llm_worker.serve(
                mock.Mock(), "sdk", interval=0, limit=5, stop=stop, log=lambda _m: None
            )
        self.assertEqual(len(passes), 2)

    def test_budget_never_comes_from_what_the_account_wrote(self) -> None:
        sub = [{"user_id": "u1", "plan": "pro", "status": "active", "limits": None}]
        db = FakeDb({"subscription": sub, "llm_usage": []})
        budget = routing.score_budget(db, "u1")
        self.assertEqual((budget.plan, budget.usage_kind, budget.limit), ("pro", "onboarding", 300))
        with self.assertRaises(routing.NoSubscription):
            routing.score_budget(FakeDb({"subscription": [], "llm_usage": []}), "u1")


if __name__ == "__main__":
    unittest.main()
