"""Routage LLM par utilisateur : le propriétaire ne paie jamais (claude-cli, sinon il
ATTEND), un tiers n'utilise jamais l'abonnement (sdk), plafond vérifié avant tout appel
payant. Aucun appel réel : backends indisponibles simulés."""

from __future__ import annotations

import os
import unittest
from datetime import UTC, datetime
from unittest import mock

import llm_worker
from scoring import llm, routing

OWNER = "owner@example.com"


class _FakeTable:
    def __init__(self, store: dict, name: str) -> None:
        self.store, self.name, self._filters, self._update = store, name, [], None

    def select(self, *_a, **_k):
        return self

    def eq(self, col, val):
        self._filters.append((col, val))
        return self

    def in_(self, col, vals):
        self._filters.append((col, tuple(vals)))
        return self

    def gte(self, col, val):
        self._filters.append((col + ">=", val))
        return self

    def lte(self, *_a):
        return self

    def order(self, *_a, **_k):
        return self

    def limit(self, *_a):
        return self

    def insert(self, row):
        self.store.setdefault(self.name, []).append(row)
        self._inserted = True
        return self

    def update(self, fields):
        self._update = fields
        return self

    def execute(self):
        rows = self.store.get(self.name, [])
        if self._update is not None:
            for r in rows:
                if all(r.get(c) == v for c, v in self._filters if not c.endswith(">=")):
                    r.update(self._update)
            return mock.Mock(data=rows)
        out = []
        for r in rows:
            ok = True
            for c, v in self._filters:
                if c.endswith(">="):
                    ok &= str(r.get(c[:-2], "")) >= str(v)
                elif isinstance(v, tuple):
                    ok &= r.get(c) in v
                else:
                    ok &= r.get(c) == v
            if ok:
                out.append(r)
        return mock.Mock(data=out)


class FakeDb:
    def __init__(self, store: dict | None = None) -> None:
        self.store = store or {}

    def table(self, name):
        return _FakeTable(self.store, name)


class BackendForTests(unittest.TestCase):
    def setUp(self) -> None:
        self.env = mock.patch.dict(os.environ, {"ALLOWED_EMAIL": OWNER, "KAIRO_USER_EMAIL": ""})
        self.env.start()

    def tearDown(self) -> None:
        self.env.stop()

    def test_owner_is_cli_everyone_else_is_sdk(self) -> None:
        self.assertEqual(routing.backend_for(OWNER), routing.CLI)
        self.assertEqual(routing.backend_for("Owner@Example.com "), routing.CLI)
        self.assertEqual(routing.backend_for("someone@else.com"), routing.SDK)
        self.assertEqual(routing.backend_for(None), routing.SDK)
        self.assertEqual(routing.current_user_email(), OWNER)

    def test_owner_waits_when_cli_is_down_never_falls_back_to_sdk(self) -> None:
        with mock.patch.object(
            llm, "resolve_client", return_value=(llm.MockClient("m"), ["CLI indisponible"])
        ) as rc:
            with self.assertRaises(routing.BackendUnavailable):
                routing.resolve_for_user(OWNER)
            rc.assert_called_once_with(routing.CLI, mock.ANY, "none")

    def test_owner_never_gets_a_billed_client(self) -> None:
        billed = llm.MockClient("m")
        billed.billed = True
        with (
            mock.patch.object(llm, "resolve_client", return_value=(billed, [])),
            self.assertRaises(routing.RoutingError),
        ):
            routing.resolve_for_user(OWNER)

    def test_external_user_never_gets_the_cli(self) -> None:
        cli = mock.Mock(spec=llm.ClaudeCLIClient)
        with mock.patch.object(llm, "resolve_client", return_value=(cli, [])) as rc:
            with self.assertRaises(routing.RoutingError):
                routing.resolve_for_user("client@example.com")
            rc.assert_called_once_with(routing.SDK, mock.ANY, "none")
        with (
            mock.patch.object(llm, "resolve_client", return_value=(llm.MockClient("m"), [])),
            self.assertRaises(routing.BackendUnavailable),
        ):
            routing.resolve_for_user("client@example.com")

    def test_override_only_mock_is_allowed(self) -> None:
        route = routing.resolve_for_user(OWNER, override="mock")
        self.assertEqual(route.backend, "mock")
        self.assertIsInstance(route.client, llm.MockClient)
        with self.assertRaises(routing.RoutingError):
            routing.resolve_for_user(OWNER, override="sdk")
        with self.assertRaises(routing.RoutingError):
            routing.resolve_for_user("client@example.com", override="claude-cli")


class QuotaTests(unittest.TestCase):
    def test_quota_checked_before_a_paid_call(self) -> None:
        now = datetime(2026, 9, 26, tzinfo=UTC)
        db = FakeDb(
            {
                "llm_usage": [
                    {"user_id": "u1", "cost_usd": 3.0, "created_at": "2026-09-10T00:00:00+00:00"},
                    {
                        "user_id": "u1",
                        "cost_usd": 9.0,
                        "created_at": "2026-08-10T00:00:00+00:00",
                    },  # mois passé
                ],
                "llm_quota": [{"user_id": "u1", "monthly_usd": 5}],
            }
        )
        self.assertAlmostEqual(routing.monthly_spend_usd(db, "u1", now), 3.0)
        routing.check_quota(db, "u1", 1.5, now)  # 4.5 ≤ 5
        with self.assertRaises(routing.QuotaExceeded):
            routing.check_quota(db, "u1", 2.5, now)  # 5.5 > 5

    def test_usage_recorded_only_for_sdk(self) -> None:
        db = FakeDb()
        client = llm.MockClient("m")
        client.stats.calls, client.stats.input_tokens, client.stats.cost_usd = 2, 100, 0.01
        routing.record_usage(
            db,
            routing.Route("x", routing.SDK, client, []),
            user_id="u1",
            job_id="j1",
            kind="rescore",
        )
        routing.record_usage(db, routing.Route(OWNER, routing.CLI, client, []), user_id="u0")
        self.assertEqual(len(db.store["llm_usage"]), 1)
        self.assertEqual(db.store["llm_usage"][0]["backend"], routing.SDK)


class WorkerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.env = mock.patch.dict(os.environ, {"ALLOWED_EMAIL": OWNER})
        self.env.start()
        self.db = FakeDb(
            {
                "kairo_users": [
                    {"id": "u-ben", "email": OWNER},
                    {"id": "u-ext", "email": "ext@example.com"},
                ],
                "llm_job": [
                    {
                        "id": "job-ben",
                        "user_id": "u-ben",
                        "kind": "rescore",
                        "payload": {"space": "job"},
                        "backend": "claude-cli",
                        "status": "queued",
                        "attempts": 0,
                    },
                    {
                        "id": "job-ext",
                        "user_id": "u-ext",
                        "kind": "rescore",
                        "payload": {},
                        "backend": "claude-cli",
                        "status": "queued",
                        "attempts": 0,
                    },
                ],
            }
        )

    def tearDown(self) -> None:
        self.env.stop()

    def test_external_job_never_runs_on_the_cli_worker(self) -> None:
        job = next(j for j in self.db.store["llm_job"] if j["id"] == "job-ext")
        with mock.patch.object(llm_worker.subprocess, "run") as run:
            status = llm_worker.run_job(self.db, job, "claude-cli", log=lambda *_: None)
        self.assertEqual(status, "failed")
        run.assert_not_called()
        self.assertIn("routage refusé", job["last_error"])

    def test_owner_job_waits_when_cli_is_down(self) -> None:
        job = next(j for j in self.db.store["llm_job"] if j["id"] == "job-ben")
        with (
            mock.patch.object(llm, "resolve_client", return_value=(llm.MockClient("m"), [])),
            mock.patch.object(llm_worker.subprocess, "run") as run,
        ):
            status = llm_worker.run_job(self.db, job, "claude-cli", log=lambda *_: None)
        self.assertEqual(status, "waiting")
        run.assert_not_called()
        self.assertEqual(job["attempts"], 0)
        self.assertIn("attend", job["last_error"])

    def test_owner_job_runs_the_script_with_user_env(self) -> None:
        job = next(j for j in self.db.store["llm_job"] if j["id"] == "job-ben")
        cli = mock.Mock(spec=llm.ClaudeCLIClient)
        cli.billed = False
        with (
            mock.patch.object(llm, "resolve_client", return_value=(cli, [])),
            mock.patch.object(
                llm_worker.subprocess,
                "run",
                return_value=mock.Mock(returncode=0, stdout="ok", stderr=""),
            ) as run,
        ):
            status = llm_worker.run_job(self.db, job, "claude-cli", log=lambda *_: None)
        self.assertEqual(status, "done")
        cmd, env = run.call_args.args[0], run.call_args.kwargs["env"]
        self.assertIn("rescore.py", cmd[1])
        self.assertIn("--space", cmd)
        self.assertEqual(env["KAIRO_USER_EMAIL"], OWNER)
        self.assertEqual(env["KAIRO_LLM_JOB_ID"], "job-ben")
        self.assertEqual(job["attempts"], 1)

    def test_command_whitelist(self) -> None:
        cmd = llm_worker.command_for("requirements", {"days": 60, "recheck": True, "evil": "--rm"})
        self.assertEqual(cmd[1:], ["requirements.py", "--days", "60", "--recheck"])


class OwnerUndefinedTests(unittest.TestCase):
    def test_no_owner_means_every_llm_script_refuses(self) -> None:
        with (
            mock.patch.dict(
                os.environ,
                {
                    "ALLOWED_EMAIL": "",
                    "OWNER_EMAIL": "",
                    "KAIRO_OWNER_EMAIL": "",
                    "KAIRO_USER_EMAIL": "",
                },
            ),
            mock.patch.object(routing, "_APP_ENV", routing.Path("/nonexistent/.env.local")),
        ):
            self.assertEqual(routing.owner_email(), "")
            with self.assertRaises(routing.RoutingError):
                routing.resolve_for_user()


class PlanQuotaTests(unittest.TestCase):
    """Quotas par plan (docs/PRICING-DECISIONS.md) appliqués AVANT un job sdk."""

    def _db(self, plan: str, status: str = "active", used_today: int = 0, limits=None) -> FakeDb:
        return FakeDb(
            {
                "subscription": [
                    {"user_id": "u1", "plan": plan, "status": status, "limits": limits}
                ],
                "llm_usage": [
                    {
                        "user_id": "u1",
                        "kind": "score",
                        "items": used_today,
                        "cost_usd": 0.1,
                        "created_at": "2026-09-27T08:00:00+00:00",
                    }
                ],
                "llm_quota": [],
            }
        )

    def test_free_plan_ten_scores_per_day(self) -> None:
        from scoring import plans

        now = datetime(2026, 9, 27, 12, tzinfo=UTC)
        db = self._db(plans.FREE, used_today=8)
        routing.check_quota(db, "u1", 0.01, now, kind="score", items=2)  # 10 ≤ 10
        with self.assertRaises(routing.QuotaExceeded):
            routing.check_quota(db, "u1", 0.01, now, kind="rescore", items=3)  # 11 > 10

    def test_pro_plan_and_stripe_metadata_override(self) -> None:
        from scoring import plans

        now = datetime(2026, 9, 27, 12, tzinfo=UTC)
        routing.check_quota(
            self._db(plans.PRO, used_today=90), "u1", 0.01, now, kind="score", items=10
        )
        with self.assertRaises(routing.QuotaExceeded):
            routing.check_quota(
                self._db(plans.PRO, used_today=95), "u1", 0.01, now, kind="score", items=10
            )
        # metadata du produit Stripe : llm_scores_per_day=120 prime sur la constante 100
        routing.check_quota(
            self._db(plans.PRO, used_today=95, limits={"llm_scores_per_day": "120"}),
            "u1",
            0.01,
            now,
            kind="score",
            items=10,
        )
        # abonnement inactif → plan free
        with self.assertRaises(routing.QuotaExceeded):
            routing.check_quota(
                self._db(plans.PRO, status="canceled", used_today=8),
                "u1",
                0.01,
                now,
                kind="score",
                items=3,
            )

    def test_spend_cap_four_dollars_all_plans(self) -> None:
        from scoring import plans

        now = datetime(2026, 9, 27, 12, tzinfo=UTC)
        db = self._db(plans.PRO)
        db.store["llm_usage"][0]["cost_usd"] = 3.9
        with self.assertRaises(routing.QuotaExceeded):
            routing.check_quota(db, "u1", 0.2, now, kind="score", items=1)
        self.assertEqual(plans.spend_cap_usd(None), 4.0)
        self.assertEqual(plans.limits_for("pro")["apply_dossiers_per_month"], 30)
        self.assertEqual(plans.limits_for("free")["deadline_extractions_per_day"], 5)
