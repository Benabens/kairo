"""Worker `sdk` : éligibilité de la tête du classement d'un compte public (docs/RANKING.md § 8).

Le worker — jamais le compte — décide de lire les exigences des annonces en tête du
classement d'un compte : après sa notation, dans le reste de son quota du jour, plafonds de
dépense vérifiés AVANT l'appel. Puis il recalcule son classement. Aucun appel réel, aucun
sous-processus réel."""

from __future__ import annotations

import os
import unittest
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

import llm_worker
from scoring import llm, plans, routing
from tests.fakes import OWNER, FakeDb

EXT = "client@example.com"


class EligibilityJobTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = TemporaryDirectory()
        self.env = mock.patch.dict(
            os.environ, {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "50"}
        )
        self.usage_dir = mock.patch.object(llm_worker, "USAGE_DIR", Path(self.tmp.name))
        self.env.start()
        self.usage_dir.start()
        self.today = datetime.now(UTC).replace(hour=0, minute=0, second=1, microsecond=0)
        self.store = {
            "kairo_users": [{"id": "u1", "email": EXT}, {"id": "u0", "email": OWNER}],
            "subscription": [{"user_id": "u1", "plan": "pro", "status": "active", "limits": None}],
            "llm_quota": [],
            "llm_usage": [],
            "llm_job": [],
        }
        self.db = FakeDb(self.store)

    def tearDown(self) -> None:
        self.usage_dir.stop()
        self.env.stop()
        self.tmp.cleanup()

    def _job(self, kind: str, user_id: str = "u1", **extra) -> dict:
        job = {
            "id": f"job-{len(self.store['llm_job'])}",
            "user_id": user_id,
            "kind": kind,
            "payload": {},
            "backend": routing.SDK if user_id == "u1" else routing.CLI,
            "status": "queued",
            "attempts": 0,
            **extra,
        }
        self.store["llm_job"].append(job)
        return job

    def _used(self, kind: str, items: int, cost: float = 0.01) -> None:
        self.store["llm_usage"].append(
            {
                "id": f"use-{len(self.store['llm_usage'])}",
                "user_id": "u1",
                "kind": kind,
                "items": items,
                "cost_usd": cost,
                "created_at": self.today.isoformat(),
            }
        )

    def _run(self, job: dict, backend: str = routing.SDK, rc: int = 0) -> tuple[str, list]:
        calls: list = []

        def fake_run(cmd, **kw):
            calls.append((list(cmd), dict(kw.get("env") or {})))
            return mock.Mock(returncode=rc, stdout="", stderr="")

        client = mock.Mock(spec=llm.SDKClient if backend == routing.SDK else llm.ClaudeCLIClient)
        client.billed = backend == routing.SDK
        email = EXT if job["user_id"] == "u1" else OWNER
        with (
            mock.patch.object(
                routing, "resolve_for_user", return_value=routing.Route(email, backend, client, [])
            ),
            mock.patch.object(llm_worker.subprocess, "run", side_effect=fake_run),
        ):
            status = llm_worker.run_job(self.db, job, backend, log=lambda _m: None)
        return status, calls

    def _open(self, kind: str) -> list[dict]:
        return [
            j
            for j in self.store["llm_job"]
            if j["kind"] == kind and j.get("status", "queued") in ("queued", "waiting", "running")
        ]

    def test_the_head_of_the_ranking_is_read_within_what_is_left_of_the_daily_quota(self) -> None:
        # Abonné : 50 annonces par jour, 47 déjà lues. Le payload ne décide de rien.
        self._used("requirements", 47)
        job = self._job("requirements", payload={"limit": 100000, "ids": "x", "recheck": True})
        status, calls = self._run(job)
        cmd, env = calls[0]
        self.assertEqual(status, "done")
        self.assertEqual(
            cmd[1:8], ["requirements.py", "--top", "50", "--limit", "3", "--kind", "all"]
        )
        self.assertIn("--usage-json", cmd)
        self.assertEqual(env["KAIRO_USER_EMAIL"], EXT)
        self.assertEqual(env["KAIRO_LLM_BATCH_MODE"], "0")  # appels directs : la passe finit

    def test_a_subscriber_gets_the_whole_head(self) -> None:
        _status, calls = self._run(self._job("requirements"))
        self.assertEqual(calls[0][0][2:6], ["--top", "50", "--limit", "50"])
        self.assertEqual(plans.ELIGIBILITY_TOP, 50)

    def test_the_head_size_is_a_setting_and_zero_switches_the_whole_chain_off(self) -> None:
        # `KAIRO_ELIGIBILITY_TOP` sur le service : régler ou couper sans redéployer du code.
        with mock.patch.dict(os.environ, {"KAIRO_ELIGIBILITY_TOP": "10"}):
            _status, calls = self._run(self._job("requirements"))
        self.assertEqual(calls[0][0][2:6], ["--top", "10", "--limit", "10"])
        self.store["llm_job"].clear()
        with mock.patch.dict(os.environ, {"KAIRO_ELIGIBILITY_TOP": "0"}):
            self.assertEqual(self._run(self._job("rescore"))[0], "done")
            self.assertEqual(self._open("requirements"), [])  # la notation n'enfile plus rien
            waiting = self._job("requirements")  # un job resté en file d'avant la coupure
            status, calls = self._run(waiting)
        self.assertEqual((status, calls), ("waiting", []))  # aucun appel
        self.assertIn("KAIRO_ELIGIBILITY_TOP", waiting["last_error"])
        for unreadable in ("", "beaucoup", "-3"):
            self.assertEqual(plans.eligibility_top({"KAIRO_ELIGIBILITY_TOP": unreadable}), 50)

    def test_quota_spent_means_no_call_and_a_retry_tomorrow(self) -> None:
        self._used("requirements", 30)
        self._used("deadlines", 20)  # même quota : extractions du jour
        job = self._job("requirements")
        status, calls = self._run(job)
        self.assertEqual((status, calls), ("waiting", []))
        self.assertTrue(job["last_error"].startswith("quota "))
        self.assertEqual(datetime.fromisoformat(job["run_after"]), routing.next_period_start("day"))

    def test_the_spend_caps_are_checked_before_any_call(self) -> None:
        with mock.patch.dict(os.environ, {"KAIRO_SPEND_CAP_USD": "0"}):  # plafond global
            job = self._job("requirements")
            status, calls = self._run(job)
        self.assertEqual((status, calls), ("waiting", []))
        self.assertIn("plafond global", job["last_error"])
        self._used("score", 9, cost=4.0)  # plafond du mois d'un abonné : 4 $
        job = self._job("requirements")
        status, calls = self._run(job)
        self.assertEqual((status, calls), ("waiting", []))
        self.assertIn("plafond mensuel", job["last_error"])

    def test_without_a_subscription_nothing_is_read(self) -> None:
        self.store["subscription"].clear()
        job = self._job("requirements")
        status, calls = self._run(job)
        self.assertEqual((status, calls), ("failed", []))
        self.assertIn("abonnement", job["last_error"])

    def test_once_read_the_ranking_of_the_account_is_recomputed(self) -> None:
        self.assertEqual(self._run(self._job("requirements"))[0], "done")
        (rerank,) = self._open("rerank")
        self.assertEqual((rerank["user_id"], rerank["backend"]), ("u1", llm_worker.NO_LLM))
        # Déjà demandé (changement de profil entre-temps) : pas de second job, pas d'erreur.
        self.assertEqual(self._run(self._job("requirements"))[0], "done")
        self.assertEqual(len(self._open("rerank")), 1)

    def _run_with_usage(self, usage_json: str) -> str:
        job = self._job("requirements")

        def pass_writing_its_usage(cmd, **_kw):
            Path(cmd[cmd.index("--usage-json") + 1]).write_text(usage_json, "utf-8")
            return mock.Mock(returncode=0, stdout="", stderr="")

        client = mock.Mock(spec=llm.SDKClient)
        client.billed = True
        route = routing.Route(EXT, routing.SDK, client, [])
        with (
            mock.patch.object(routing, "resolve_for_user", return_value=route),
            mock.patch.object(llm_worker.subprocess, "run", side_effect=pass_writing_its_usage),
        ):
            return llm_worker.run_job(self.db, job, routing.SDK, log=lambda _m: None)

    def test_nothing_read_means_no_ranking_to_recompute(self) -> None:
        status = self._run_with_usage('{"scored": 0, "remaining": 0, "nothing_to_do": true}')
        self.assertEqual(status, "done")
        self.assertEqual(self._open("rerank"), [])

    def test_what_counts_is_what_was_read_not_what_is_left_to_read(self) -> None:
        # Trois annonces lues, plus rien en file : le classement est quand même à refaire.
        status = self._run_with_usage('{"scored": 3, "remaining": 0, "nothing_to_do": true}')
        self.assertEqual(status, "done")
        self.assertEqual(len(self._open("rerank")), 1)

    def test_the_scoring_of_an_account_is_followed_by_the_reading_of_its_head(self) -> None:
        self.assertEqual(self._run(self._job("rescore"))[0], "done")
        (asked,) = self._open("requirements")
        self.assertEqual((asked["user_id"], asked["backend"]), ("u1", routing.SDK))
        self.assertEqual(self._open("rerank"), [])  # le classement suivra la lecture

    def test_a_failed_pass_asks_for_nothing_more(self) -> None:
        self._run(self._job("rescore"), rc=1)
        self._run(self._job("requirements"), rc=1)
        self.assertEqual(len(self._open("requirements")), 1)  # celui qui vient d'échouer
        self.assertEqual(self._open("rerank"), [])

    def test_the_owner_keeps_his_own_passes_on_his_mac(self) -> None:
        # Son job d'exigences se lance comme avant, options de son payload comprises, et
        # n'enfile rien : sa nuit enchaîne elle-même le classement (nightly_update.sh).
        job = self._job("requirements", user_id="u0", payload={"limit": 30})
        status, calls = self._run(job, backend=routing.CLI)
        self.assertEqual(status, "done")
        self.assertEqual(calls[0][0][1:4], ["requirements.py", "--limit", "30"])
        rescore = self._job("rescore", user_id="u0")
        self._run(rescore, backend=routing.CLI)
        self.assertEqual(self._open("requirements"), [])
        self.assertEqual(self._open("rerank"), [])

    def test_the_other_owner_passes_still_never_run_for_another_account(self) -> None:
        for kind in ("score", "deadlines", "apply_plan"):
            job = self._job(kind)
            status, calls = self._run(job)
            self.assertEqual((status, calls), ("failed", []), kind)
            self.assertIn("réservé au propriétaire", job["last_error"])


if __name__ == "__main__":
    unittest.main()
