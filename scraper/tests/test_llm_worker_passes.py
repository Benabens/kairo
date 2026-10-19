"""llm_worker.py (session « kairo », 016) complété par le chantier backend LLM (018) :
- chaque passe écrit un JSON d'usage (--usage-json) que le worker cumule dans
  `llm_job.usage` et `llm_job.progress` (« N offres à renoter · état · tokens ») ;
- un job `rescore` enchaîne des passes bornées jusqu'à « Rien à noter » ;
- un job sdk tourne en mode lot (Message Batches, KAIRO_LLM_BATCH_MODE=1) ;
- le worker se signe (`worker`). Aucun LLM, aucune base : FakeDb + subprocess simulé."""

from __future__ import annotations

import json
import os
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

import llm_worker
from scoring import llm
from tests.fakes import OWNER, FakeDb


def _usage(scored: int, remaining: int, nothing_to_do: bool = False) -> dict:
    return {
        "backend": "claude-cli", "model": "claude-haiku-4-5", "billed": False, "calls": 2,
        "input_tokens": 1000, "output_tokens": 100, "cache_read_tokens": 0,
        "cache_write_tokens": 0, "cost_usd": 0.002, "scored": scored, "planned": scored,
        "remaining": remaining, "nothing_to_do": nothing_to_do,
    }


class _Runner:
    """subprocess.run simulé : écrit le JSON d'usage de la k-ième passe."""

    def __init__(self, passes: list[dict | None], rcs: list[int] | None = None) -> None:
        self.passes, self.rcs, self.calls = passes, rcs or [], []

    def __call__(self, cmd, **kw):
        k = len(self.calls)
        self.calls.append((list(cmd), dict(kw.get("env") or {})))
        usage = self.passes[k] if k < len(self.passes) else None
        if usage is not None and "--usage-json" in cmd:
            Path(cmd[cmd.index("--usage-json") + 1]).write_text(json.dumps(usage))
        rc = self.rcs[k] if k < len(self.rcs) else 0
        return mock.Mock(returncode=rc, stdout="ok", stderr="")


class PassesTests(unittest.TestCase):
    def setUp(self) -> None:
        self.env = mock.patch.dict(os.environ, {"ALLOWED_EMAIL": OWNER})
        self.env.start()
        self.tmp = TemporaryDirectory()
        self.usage_dir = mock.patch.object(llm_worker, "USAGE_DIR", Path(self.tmp.name))
        self.usage_dir.start()
        def job(jid: str, uid: str, kind: str, payload: dict, backend: str) -> dict:
            return {"id": jid, "user_id": uid, "kind": kind, "payload": payload,
                    "backend": backend, "status": "queued", "attempts": 0}

        self.db = FakeDb({
            "kairo_users": [
                {"id": "u-ben", "email": OWNER}, {"id": "u-ext", "email": "ext@example.com"},
            ],
            "llm_job": [
                job("job-ben", "u-ben", "rescore", {"space": "job"}, "claude-cli"),
                job("job-req", "u-ben", "requirements", {"days": 60}, "claude-cli"),
                job("job-ext", "u-ext", "rescore", {}, "sdk"),
            ],
            "subscription": [{"user_id": "u-ext", "plan": "pro", "status": "active"}],
        })
        self.cli = mock.Mock(spec=llm.ClaudeCLIClient)
        self.cli.billed = False

    def tearDown(self) -> None:
        self.usage_dir.stop()
        self.tmp.cleanup()
        self.env.stop()

    def _job(self, job_id: str) -> dict:
        return next(j for j in self.db.store["llm_job"] if j["id"] == job_id)

    def _run(self, job_id: str, runner: _Runner, backend: str = "claude-cli", client=None) -> str:
        with (
            mock.patch.object(llm, "resolve_client", return_value=(client or self.cli, [])),
            mock.patch.object(llm_worker.subprocess, "run", side_effect=runner),
        ):
            return llm_worker.run_job(self.db, self._job(job_id), backend, log=lambda *_: None)

    def test_rescore_runs_passes_until_nothing_is_left_and_cumulates(self) -> None:
        runner = _Runner([_usage(300, 200), _usage(200, 0), _usage(0, 0, nothing_to_do=True)])
        status = self._run("job-ben", runner)
        job = self._job("job-ben")
        self.assertEqual(status, "done")
        self.assertEqual(len(runner.calls), 3)
        self.assertEqual(job["progress"]["scored"], 500)
        self.assertEqual(job["progress"]["remaining"], 0)
        self.assertEqual(job["progress"]["passes"], 3)
        self.assertEqual(job["usage"]["input_tokens"], 3000)
        self.assertEqual(job["usage"]["calls"], 6)
        self.assertEqual(job["usage"]["backend"], "claude-cli")
        self.assertTrue(job["worker"])
        cmd, env = runner.calls[0]
        self.assertIn("--usage-json", cmd)
        self.assertEqual(env["KAIRO_LLM_BATCH_MODE"], "0")

    def test_a_scan_or_catalogue_job_never_runs_for_another_account(self) -> None:
        # `score` écrit le fichier que l'ingestion lit au nom de Ben : exécuté pour un autre
        # compte, il réécrirait SES notes avec le profil de ce compte. (Les exigences de la
        # tête du classement d'un compte : tests/test_llm_worker_eligibility.py.)
        for kind in ("score", "deadlines", "apply_plan"):
            job = {"id": f"job-{kind}", "user_id": "u-ext", "kind": kind, "payload": {},
                   "backend": "sdk", "status": "queued", "attempts": 0}
            self.db.store["llm_job"].append(job)
            runner = _Runner([None])
            with mock.patch.object(llm_worker.subprocess, "run", runner):
                status = llm_worker.run_job(self.db, job, "sdk", log=lambda *_: None)
            self.assertEqual((status, runner.calls), ("failed", []), kind)
            self.assertIn("réservé au propriétaire", job["last_error"])

    def test_other_kinds_run_a_single_pass(self) -> None:
        runner = _Runner([_usage(40, 0)])
        status = self._run("job-req", runner)
        self.assertEqual(status, "done")
        self.assertEqual(len(runner.calls), 1)
        self.assertEqual(self._job("job-req")["progress"]["scored"], 40)

    def test_failed_pass_keeps_the_usage_and_waits(self) -> None:
        runner = _Runner([_usage(100, 900)], rcs=[1])
        status = self._run("job-ben", runner)
        job = self._job("job-ben")
        self.assertEqual(status, "waiting")
        self.assertEqual(job["usage"]["input_tokens"], 1000)  # ce qui a été fait est compté
        self.assertEqual(job["progress"]["remaining"], 900)
        self.assertEqual(job["backend"], "claude-cli")  # jamais basculé

    def test_pass_loop_is_bounded(self) -> None:
        runner = _Runner([_usage(1, 999)] * (llm_worker.MAX_PASSES + 5))
        with mock.patch.object(llm_worker, "MAX_PASSES", 3):
            status = self._run("job-ben", runner)
        self.assertEqual(status, "waiting")
        self.assertEqual(len(runner.calls), 3)
        self.assertIn("passes", self._job("job-ben")["last_error"])

    def test_sdk_job_runs_in_batch_mode_with_the_job_id(self) -> None:
        sdk = mock.Mock(spec=llm.SDKClient)
        sdk.billed = True
        # Compte déjà noté une fois : la notation du jour part en lots (la première, non).
        self.db.store.setdefault("llm_usage", []).append(
            {"id": "x", "user_id": self._job("job-ext")["user_id"], "kind": "onboarding",
             "items": 40, "cost_usd": 0.02, "created_at": "2026-01-01T00:00:00+00:00"}
        )
        runner = _Runner([_usage(10, 0, nothing_to_do=True)])
        with mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "sk-test"}), mock.patch.object(
            llm_worker.routing, "check_quota", return_value=None
        ):
            status = self._run("job-ext", runner, backend="sdk", client=sdk)
        self.assertEqual(status, "done")
        _cmd, env = runner.calls[0]
        self.assertEqual(env["KAIRO_LLM_BATCH_MODE"], "1")
        self.assertEqual(env["KAIRO_LLM_JOB_ID"], "job-ext")

    def test_retry_resumes_the_cumul_instead_of_overwriting_it(self) -> None:
        # Tentative précédente : 300 notées, 3 000 tokens, puis limite d'usage → waiting.
        job = self._job("job-ben")
        job.update({
            "status": "waiting", "attempts": 1,
            "progress": {"scored": 300, "planned": 1245, "remaining": 945, "passes": 1},
            "usage": {"calls": 3, "input_tokens": 3000, "output_tokens": 300, "cost_usd": 0.006},
        })
        runner = _Runner([_usage(200, 0, nothing_to_do=True)])
        status = self._run("job-ben", runner)
        self.assertEqual(status, "done")
        self.assertEqual(job["progress"]["scored"], 500)  # 300 + 200, rien d'écrasé
        self.assertEqual(job["progress"]["passes"], 2)
        self.assertEqual(job["usage"]["input_tokens"], 4000)
        self.assertEqual(job["attempts"], 2)

    def test_a_job_already_claimed_by_another_worker_is_skipped(self) -> None:
        job = self._job("job-ben")
        job["status"] = "running"  # pris par l'autre consommateur entre la lecture et ici
        runner = _Runner([_usage(1, 0, nothing_to_do=True)])
        status = self._run("job-ben", runner)
        self.assertEqual(status, "skipped")
        self.assertEqual(runner.calls, [])  # jamais exécuté deux fois

    def test_timeout_waits_and_keeps_the_batch_ledger(self) -> None:
        job = self._job("job-ext")
        job["batch"] = {"batch_id": "msgbatch_9", "custom_ids": ["k1"]}
        sdk = mock.Mock(spec=llm.SDKClient)
        sdk.billed = True

        def boom(cmd, **kw):
            raise subprocess.TimeoutExpired(cmd, 1)

        with (
            mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "sk-test"}),
            mock.patch.object(llm_worker.routing, "check_quota", return_value=None),
            mock.patch.object(llm, "resolve_client", return_value=(sdk, [])),
            mock.patch.object(llm_worker.subprocess, "run", side_effect=boom),
        ):
            status = llm_worker.run_job(self.db, job, "sdk", log=lambda *_: None)
        self.assertEqual(status, "waiting")
        self.assertEqual(job["batch"]["batch_id"], "msgbatch_9")  # registre conservé : reprise

    def test_a_pass_that_always_times_out_is_given_up_and_never_logs_an_email(self) -> None:
        job = self._job("job-ext")
        job["attempts"] = llm_worker.MAX_ATTEMPTS - 1
        sdk = mock.Mock(spec=llm.SDKClient)
        sdk.billed = True
        lines: list[str] = []
        seen_env: list[dict] = []

        def boom(cmd, **kw):
            seen_env.append(kw["env"])
            raise subprocess.TimeoutExpired(cmd, 1)

        with (
            mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "sk-test"}),
            mock.patch.object(llm_worker.routing, "check_quota", return_value=None),
            mock.patch.object(llm, "resolve_client", return_value=(sdk, [])),
            mock.patch.object(llm_worker.subprocess, "run", side_effect=boom),
        ):
            status = llm_worker.run_job(self.db, job, "sdk", log=lines.append)
        self.assertEqual(status, "failed")  # plus de reprise sans fin
        self.assertIn("durée maximale", job["last_error"])
        self.assertNotIn("ext@example.com", "\n".join(lines))  # journal hébergé : pas d'adresse
        self.assertIn("compte u-ext", "\n".join(lines))
        # La passe reçoit de quoi sortir d'elle-même (usage journalisé) avant d'être coupée.
        soft = int(seen_env[0]["KAIRO_PASS_SOFT_TIMEOUT_S"])
        self.assertLess(soft, llm_worker.ACCOUNT_PASS_TIMEOUT_S)

    def test_subscribers_jobs_are_served_first_on_the_billed_backend(self) -> None:
        def job(jid: str, uid: str, created: str) -> dict:
            return {"id": jid, "user_id": uid, "kind": "rescore", "payload": {}, "backend": "sdk",
                    "status": "queued", "attempts": 0, "created_at": created,
                    "run_after": "2026-01-01T00:00:00+00:00"}

        db = FakeDb({
            "llm_job": [
                job("free-1", "u-free-1", "2026-10-09T08:00:00+00:00"),
                job("free-2", "u-free-2", "2026-10-09T08:01:00+00:00"),
                job("pro-1", "u-pro", "2026-10-09T08:02:00+00:00"),
                job("past-1", "u-past", "2026-10-09T08:03:00+00:00"),
            ],
            "subscription": [
                {"user_id": "u-pro", "plan": "pro", "status": "active"},
                # Résilié : plus de priorité.
                {"user_id": "u-past", "plan": "pro", "status": "canceled"},
                {"user_id": "u-free-1", "plan": "free", "status": "none"},
            ],
        })
        picked = [j["id"] for j in llm_worker.pick_jobs(db, "sdk", 3)]
        # L'abonné devant, puis l'ordre d'arrivée.
        self.assertEqual(picked, ["pro-1", "free-1", "free-2"])
        # Le backend du propriétaire garde l'ordre d'arrivée, sans regarder les abonnements.
        for row in db.store["llm_job"]:
            row["backend"] = "claude-cli"
        owner_side = [j["id"] for j in llm_worker.pick_jobs(db, "claude-cli", 2)]
        self.assertEqual(owner_side, ["free-1", "free-2"])

    def test_command_for_adds_usage_json_only_when_asked(self) -> None:
        self.assertNotIn("--usage-json", llm_worker.command_for("rescore", {}))
        cmd = llm_worker.command_for("rescore", {"space": "job"}, usage_path=Path("/tmp/u.json"))
        self.assertEqual(cmd[cmd.index("--usage-json") + 1], "/tmp/u.json")
        # score.py / apply_plan.py n'écrivent pas de JSON d'usage : jamais le flag.
        self.assertNotIn("--usage-json", llm_worker.command_for("score", {}, usage_path=Path("/x")))


if __name__ == "__main__":
    unittest.main()
