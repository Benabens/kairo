"""llm_worker.py (session « kairo », 016) complété par le chantier backend LLM (018) :
- chaque passe écrit un JSON d'usage (--usage-json) que le worker cumule dans
  `llm_job.usage` et `llm_job.progress` (« N offres à renoter · état · tokens ») ;
- un job `rescore` enchaîne des passes bornées jusqu'à « Rien à noter » ;
- un job sdk tourne en mode lot (Message Batches, KAIRO_LLM_BATCH_MODE=1) ;
- le worker se signe (`worker`). Aucun LLM, aucune base : FakeDb + subprocess simulé."""

from __future__ import annotations

import json
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

import llm_worker
from scoring import llm
from tests.test_llm_routing import OWNER, FakeDb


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
        runner = _Runner([_usage(10, 0, nothing_to_do=True)])
        with mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "sk-test"}), mock.patch.object(
            llm_worker.routing, "check_quota", return_value=None
        ):
            status = self._run("job-ext", runner, backend="sdk", client=sdk)
        self.assertEqual(status, "done")
        _cmd, env = runner.calls[0]
        self.assertEqual(env["KAIRO_LLM_BATCH_MODE"], "1")
        self.assertEqual(env["KAIRO_LLM_JOB_ID"], "job-ext")

    def test_command_for_adds_usage_json_only_when_asked(self) -> None:
        self.assertNotIn("--usage-json", llm_worker.command_for("rescore", {}))
        cmd = llm_worker.command_for("rescore", {"space": "job"}, usage_path=Path("/tmp/u.json"))
        self.assertEqual(cmd[cmd.index("--usage-json") + 1], "/tmp/u.json")
        # score.py / apply_plan.py n'écrivent pas de JSON d'usage : jamais le flag.
        self.assertNotIn("--usage-json", llm_worker.command_for("score", {}, usage_path=Path("/x")))


if __name__ == "__main__":
    unittest.main()
