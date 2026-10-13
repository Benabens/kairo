"""Worker : le job `rerank` (migration 100) — recalcul du classement d'un compte, sans IA.
Aucun appel réel, aucun sous-processus réel."""

from __future__ import annotations

import os
import unittest
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

import llm_worker
from scoring import routing
from tests.fakes import OWNER, FakeDb

EXT = "client@example.com"


class RerankJobTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = TemporaryDirectory()
        self.patches = [
            # Plafond global à 0 : aucun appel payant n'est possible, pour personne.
            mock.patch.dict(os.environ, {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "0"}),
            mock.patch.object(llm_worker, "USAGE_DIR", Path(self.tmp.name)),
        ]
        for p in self.patches:
            p.start()
        today = datetime.now(UTC).replace(hour=0, minute=0, second=1, microsecond=0)
        self.store = {
            "kairo_users": [{"id": "u1", "email": EXT}, {"id": "u0", "email": OWNER}],
            "subscription": [],
            "llm_quota": [],
            # Quota du jour du compte gratuit déjà dépensé.
            "llm_usage": [
                {
                    "id": "a",
                    "user_id": "u1",
                    "kind": "score",
                    "items": 10,
                    "cost_usd": 0.01,
                    "created_at": today.isoformat(),
                }
            ],
            "llm_job": [],
        }
        self.db = FakeDb(self.store)

    def tearDown(self) -> None:
        for p in reversed(self.patches):
            p.stop()
        self.tmp.cleanup()

    def _job(self, kind: str = "rerank", user_id: str = "u1", **extra) -> dict:
        job = {
            "id": f"job-{len(self.store['llm_job'])}",
            "user_id": user_id,
            "kind": kind,
            "payload": {},
            "backend": llm_worker.NO_LLM if kind == "rerank" else routing.SDK,
            "status": "queued",
            "attempts": 0,
            "run_after": "2026-01-01T00:00:00+00:00",
            "created_at": f"2026-01-01T00:00:0{len(self.store['llm_job'])}+00:00",
            **extra,
        }
        self.store["llm_job"].append(job)
        return job

    def _run(self, job: dict, rc: int = 0) -> tuple[str, list]:
        calls: list = []

        def fake_run(cmd, **kw):
            calls.append((list(cmd), dict(kw.get("env") or {})))
            return mock.Mock(returncode=rc, stdout="", stderr="boom" if rc else "")

        with (
            mock.patch.object(routing, "resolve_for_user") as resolve,
            mock.patch.object(llm_worker.subprocess, "run", side_effect=fake_run),
        ):
            status = llm_worker.run_job(self.db, job, routing.SDK, log=lambda _m: None)
        self.routed = resolve.called
        return status, calls

    def test_a_rerank_runs_whatever_the_quota_and_the_spend_cap_and_calls_no_ai(self) -> None:
        job = self._job()
        status, calls = self._run(job)
        cmd, _env = calls[0]
        self.assertEqual((status, job["status"]), ("done", "done"))
        self.assertEqual(cmd[1:], ["rerank.py", "--user-id", "u1", "--stale-facts"])
        self.assertFalse(self.routed)  # aucun backend d'IA n'est même résolu

    def test_the_owner_rerank_runs_on_the_always_on_worker_not_on_his_mac(self) -> None:
        job = self._job(user_id="u0")
        status, calls = self._run(job)
        self.assertEqual(status, "done")
        self.assertEqual(calls[0][0][1:], ["rerank.py", "--user-id", "u0", "--stale-facts"])

    def test_nothing_the_account_wrote_in_the_job_changes_what_runs(self) -> None:
        job = self._job(payload={"reason": "x", "all": True, "user_id": "u0", "report": 50})
        _status, calls = self._run(job)
        self.assertEqual(calls[0][0][1:], ["rerank.py", "--user-id", "u1", "--stale-facts"])

    def test_a_failed_rerank_is_retried_then_given_up(self) -> None:
        job = self._job()
        status, _calls = self._run(job, rc=1)
        self.assertEqual((status, job["status"], job["attempts"]), ("waiting", "waiting", 1))
        self.assertIn("boom", job["last_error"])
        job["attempts"] = llm_worker.MAX_ATTEMPTS - 1
        status, _calls = self._run(job, rc=1)
        self.assertEqual((status, job["status"]), ("failed", "failed"))

    def test_a_profile_changed_while_it_ran_puts_the_job_back_instead_of_done(self) -> None:
        # La RPC a marqué le job « à refaire » pendant sa passe (migration 100) : il n'est pas
        # dit terminé, il repart tout de suite — sans user une tentative, sans le drapeau.
        job = self._job()

        def changed_meanwhile(cmd, **_kw):
            job["payload"] = {"reason": "profile_changed", "again": True}
            return mock.Mock(returncode=0, stdout="", stderr="")

        with mock.patch.object(llm_worker.subprocess, "run", side_effect=changed_meanwhile):
            status = llm_worker.run_job(self.db, job, routing.SDK, log=lambda _m: None)
        self.assertEqual((status, job["status"], job["attempts"]), ("waiting", "queued", 0))
        self.assertEqual(job["payload"], {"reason": "profile_changed"})
        self.assertLessEqual(datetime.fromisoformat(job["run_after"]), datetime.now(UTC))
        # Passe suivante, plus rien n'a changé : terminé.
        status, _calls = self._run(job)
        self.assertEqual((status, job["status"]), ("done", "done"))

    def test_a_job_already_taken_is_not_run_twice(self) -> None:
        job = self._job(status="running")
        status, calls = self._run(job)
        self.assertEqual((status, calls), ("skipped", []))

    def test_jobs_without_ai_go_first_and_only_to_the_always_on_worker(self) -> None:
        rescore = self._job("rescore")
        rerank = self._job("rerank", user_id="u0")
        mac = self._job("rescore", user_id="u0", backend=routing.CLI)
        picked = llm_worker.pick_jobs(self.db, routing.SDK, 20)
        self.assertEqual([j["id"] for j in picked], [rerank["id"], rescore["id"]])
        picked = llm_worker.pick_jobs(self.db, routing.CLI, 20)
        self.assertEqual([j["id"] for j in picked], [mac["id"]])

    def test_a_rerank_does_not_wait_behind_a_long_queue_of_ai_jobs(self) -> None:
        # Plus de jobs d'IA en attente que le worker n'en relit par passe : le recalcul d'un
        # compte, arrivé le dernier, passe quand même en premier.
        for n in range(llm_worker.PICK_POOL + 30):
            self._job("rescore", user_id=f"client-{n}")
        rerank = self._job("rerank")
        picked = llm_worker.pick_jobs(self.db, routing.SDK, 20)
        self.assertEqual(picked[0]["id"], rerank["id"])
        self.assertEqual(len(picked), 20)


if __name__ == "__main__":
    unittest.main()
