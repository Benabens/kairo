"""Plafonds de dépense du lancement public : global (`KAIRO_SPEND_CAP_USD`, tous comptes),
par plan (0,50 $ gratuit, 4 $ Pro), et date de reprise d'un job refusé. Aucun appel réel."""

from __future__ import annotations

import os
import unittest
from datetime import UTC, datetime, timedelta
from unittest import mock

import llm_worker
from scoring import llm, plans, routing
from tests.fakes import OWNER, FakeDb

NOW = datetime(2026, 10, 6, 12, tzinfo=UTC)


def usage(user: str, cost: float, *, kind: str = "score", items: int = 0, day: int = 5) -> dict:
    return {
        "user_id": user,
        "kind": kind,
        "items": items,
        "cost_usd": cost,
        "created_at": f"2026-10-{day:02d}T08:00:00+00:00",
    }


def db_with(rows: list[dict], plan: str = plans.PRO) -> FakeDb:
    return FakeDb(
        {
            "subscription": [{"user_id": "u1", "plan": plan, "status": "active", "limits": None}],
            "llm_usage": rows,
            "llm_quota": [],
        }
    )


class GlobalCapTests(unittest.TestCase):
    def test_everyone_is_stopped_once_all_accounts_together_reach_the_cap(self) -> None:
        # u1 n'a presque rien dépensé : ce sont les AUTRES comptes qui ont rempli le plafond.
        db = db_with([usage("u1", 0.1), usage("u2", 5.0), usage("u3", 4.8)])
        with mock.patch.dict(os.environ, {"KAIRO_SPEND_CAP_USD": "10"}):
            with self.assertRaises(routing.GlobalCapReached) as ctx:
                routing.check_quota(db, "u1", 0.2, NOW, kind="score", items=1)  # 9.9 + 0.2 > 10
            self.assertEqual(ctx.exception.retry_at, datetime(2026, 11, 1, tzinfo=UTC))
            routing.check_quota(db, "u1", 0.05, NOW, kind="score", items=1)  # 9.95 ≤ 10

    def test_last_month_does_not_count(self) -> None:
        old = usage("u2", 40.0) | {"created_at": "2026-09-30T23:00:00+00:00"}
        with mock.patch.dict(os.environ, {"KAIRO_SPEND_CAP_USD": "10"}):
            routing.check_global_cap(db_with([old]), 1.0, NOW)

    def test_unset_or_unreadable_cap_is_never_unlimited(self) -> None:
        self.assertEqual(plans.global_spend_cap_usd({}), 50.0)
        self.assertEqual(plans.global_spend_cap_usd({"KAIRO_SPEND_CAP_USD": "beaucoup"}), 50.0)
        self.assertEqual(plans.global_spend_cap_usd({"KAIRO_SPEND_CAP_USD": "-1"}), 50.0)
        self.assertEqual(plans.global_spend_cap_usd({"KAIRO_SPEND_CAP_USD": " 120.5 "}), 120.5)

    def test_zero_cap_blocks_every_paid_call(self) -> None:
        with (
            mock.patch.dict(os.environ, {"KAIRO_SPEND_CAP_USD": "0"}),
            self.assertRaises(routing.GlobalCapReached),
        ):
            routing.check_global_cap(db_with([]), 0.0001, NOW)


class EngagedBatchTests(unittest.TestCase):
    """Un lot soumis n'est compté dans `llm_usage` qu'à sa fin : il pèse quand même."""

    def _db(self) -> FakeDb:
        db = db_with([usage("u2", 9.0)])
        selection = [{"id": f"o{i}"} for i in range(1000)]  # 1 000 offres en lot ≈ 0,30 $
        db.store["llm_job"] = [
            {
                "id": "j-pending",
                "backend": "sdk",
                "status": "waiting",
                "batch": {"batch_id": "msgbatch_1", "selection": selection},
            },
            {
                "id": "j-done",
                "backend": "sdk",
                "status": "done",
                "batch": {"batch_id": "msgbatch_0", "selection": selection},
            },
            {"id": "j-idle", "backend": "sdk", "status": "waiting", "batch": None},
        ]
        return db

    def test_submitted_batches_count_against_the_global_cap(self) -> None:
        db = self._db()
        with mock.patch.dict(os.environ, {"KAIRO_LLM_MODEL": "claude-haiku-4-5"}):
            self.assertAlmostEqual(routing.engaged_usd(db), 0.30)
        self.assertEqual(routing.engaged_usd(db, exclude_job_id="j-pending"), 0.0)
        env = {"KAIRO_SPEND_CAP_USD": "10", "KAIRO_LLM_MODEL": "claude-haiku-4-5"}
        with mock.patch.dict(os.environ, env):
            routing.check_quota(db, "u1", 0.9, NOW)  # 9.0 + 0.9 ≤ 10 sans le lot en cours
            with self.assertRaises(routing.GlobalCapReached):
                routing.check_quota(db, "u1", 0.9, NOW, engaged=routing.engaged_usd(db))


class SpendSumTests(unittest.TestCase):
    def test_sum_is_done_in_the_database_when_the_rpc_exists(self) -> None:
        db = mock.Mock()
        db.rpc.return_value.execute.return_value.data = 12.5
        self.assertEqual(routing.global_monthly_spend_usd(db, NOW), 12.5)
        db.rpc.assert_called_once_with(
            "llm_spend_usd", {"p_since": "2026-10-01T00:00:00+00:00", "p_user": None}
        )
        db.table.assert_not_called()

    def test_without_the_rpc_the_sum_reads_every_page(self) -> None:
        # 2 500 lignes : une lecture d'une seule page (1 000) sous-compterait la dépense.
        db = db_with([usage(f"u{i % 7}", 0.01) for i in range(2500)])
        self.assertAlmostEqual(routing.global_monthly_spend_usd(db, NOW), 25.0)
        self.assertAlmostEqual(routing.monthly_spend_usd(db, "u0", NOW), 3.58)


class PlanCapTests(unittest.TestCase):
    def test_a_free_account_never_costs_more_than_fifty_cents(self) -> None:
        db = db_with([usage("u1", 0.45)], plan=plans.FREE)
        with self.assertRaises(routing.QuotaExceeded) as ctx:
            routing.check_quota(db, "u1", 0.1, NOW)
        self.assertNotIsInstance(ctx.exception, routing.GlobalCapReached)
        routing.check_quota(db_with([usage("u1", 0.45)], plan=plans.PRO), "u1", 0.1, NOW)
        self.assertEqual(plans.spend_cap_usd(None), 0.5)
        self.assertEqual(plans.spend_cap_usd("inconnu"), 0.5)
        self.assertEqual(plans.spend_cap_usd(plans.PRO, {"api_spend_cap_usd_per_month": "6"}), 6.0)

    def test_a_cancelled_pro_falls_back_to_free_limits_not_its_old_stripe_ones(self) -> None:
        stripe = {"llm_scores_per_day": "150", "api_spend_cap_usd_per_month": "4"}
        db = db_with([usage("u1", 0.45)])
        db.store["subscription"][0].update(status="canceled", limits=stripe)
        sub = routing.subscription_for(db, "u1")
        self.assertEqual((sub["plan"], sub["limits"]), (plans.FREE, None))
        with self.assertRaises(routing.QuotaExceeded):
            routing.check_quota(db, "u1", 0.1, NOW)  # plafond gratuit 0,50 $, pas 4 $
        db.store["subscription"][0]["status"] = "active"
        routing.check_quota(db, "u1", 0.1, NOW)

    def test_a_pro_account_using_every_quota_stays_under_its_cap(self) -> None:
        lim = plans.LIMITS[plans.PRO]
        worst = (
            plans.estimate_usd("rescore", 30 * lim["llm_scores_per_day"], batch=True)
            + plans.estimate_usd(
                "requirements", 30 * lim["deadline_extractions_per_day"], batch=True
            )
            + plans.estimate_usd("apply_plan", lim["apply_dossiers_per_month"])
            + plans.estimate_usd("capture_extract", lim["capture_extractions_per_month"])
            + plans.estimate_usd("agenda_extract", lim["agenda_extractions_per_month"])
            + plans.estimate_usd("mail_classify", lim["mail_reads_per_month"])
            + plans.estimate_usd("cv_sheet", lim["cv_sheets_per_month"])
        )
        self.assertLess(worst, plans.spend_cap_usd(plans.PRO))

    def test_a_day_quota_resumes_tomorrow_a_month_quota_next_month(self) -> None:
        db = db_with([usage("u1", 0.01, items=10, day=6)], plan=plans.FREE)
        with self.assertRaises(routing.QuotaExceeded) as ctx:
            routing.check_quota(db, "u1", 0.001, NOW, kind="score", items=1)
        self.assertEqual(ctx.exception.retry_at, datetime(2026, 10, 7, tzinfo=UTC))
        db = db_with([usage("u1", 0.01, kind="apply_plan", items=3)], plan=plans.FREE)
        with self.assertRaises(routing.QuotaExceeded) as ctx:
            routing.check_quota(db, "u1", 0.001, NOW, kind="apply_plan", items=1)
        self.assertEqual(ctx.exception.retry_at, datetime(2026, 11, 1, tzinfo=UTC))
        self.assertEqual(
            routing.next_period_start("month", datetime(2026, 12, 31, 23, tzinfo=UTC)),
            datetime(2027, 1, 1, tzinfo=UTC),
        )


class WorkerCapTests(unittest.TestCase):
    def _run(self, store: dict) -> tuple[str, dict]:
        db = FakeDb(store)
        billed = llm.MockClient("m")
        with (
            mock.patch.dict(os.environ, {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "10"}),
            mock.patch.object(
                routing,
                "resolve_for_user",
                return_value=routing.Route("client@example.com", routing.SDK, billed, []),
            ),
            mock.patch.object(llm_worker.subprocess, "run") as run,
        ):
            status = llm_worker.run_job(db, store["llm_job"][0], routing.SDK, log=lambda _m: None)
            self.ran = run.called
        return status, store["llm_job"][0]

    def _store(self, usage_rows: list[dict]) -> dict:
        return {
            "kairo_users": [{"id": "u1", "email": "client@example.com"}],
            "subscription": [{"user_id": "u1", "plan": "pro", "status": "active", "limits": None}],
            "llm_quota": [],
            "llm_usage": usage_rows,
            "llm_job": [
                {
                    "id": "job-0001",
                    "user_id": "u1",
                    "kind": "rescore",
                    "payload": {"items": 100},
                    "backend": routing.SDK,
                    "status": "queued",
                    "attempts": 0,
                }
            ],
        }

    def test_global_cap_parks_the_job_without_any_call_and_rechecks_within_hours(self) -> None:
        month = datetime.now(UTC).strftime("%Y-%m")
        row = usage("u9", 10.0) | {"created_at": f"{month}-01T00:00:01+00:00"}
        status, job = self._run(self._store([row]))
        self.assertEqual(status, "waiting")
        self.assertFalse(self.ran)
        self.assertEqual(job["attempts"], 0)  # un job qui attend le plafond n'use pas ses essais
        self.assertIn("plafond global", job["last_error"])
        wait = datetime.fromisoformat(job["run_after"]) - datetime.now(UTC)
        self.assertLessEqual(wait, timedelta(hours=llm_worker.GLOBAL_CAP_RETRY_H))

    def test_under_the_caps_the_job_runs(self) -> None:
        store = self._store([])
        with mock.patch.object(llm_worker, "_read_usage", return_value=None):
            self._run(store)
        self.assertTrue(self.ran)


if __name__ == "__main__":
    unittest.main()
