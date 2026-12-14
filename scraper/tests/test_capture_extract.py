"""Capture du Réseau — la note lue par le worker quand Gemini n'a pas répondu (migration 115).

Ce que ces tests tiennent : le worker lit le MÊME prompt que Gemini (fichier témoin partagé
avec l'app) ; le propriétaire passe par son abonnement, tout autre compte par l'API, quota et
plafonds vérifiés AVANT l'appel ; une note que personne n'attend plus n'est pas lue ; la note
n'apparaît dans aucun journal. Aucun appel réel. Les notes sont fictives.
"""

from __future__ import annotations

import json
import os
import plistlib
import threading
import unittest
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest import mock

import capture_extract
import llm_worker
from scoring import llm, plans, routing
from scoring.backends import Completion
from tests.fakes import OWNER, FakeDb

EXT = "client@example.com"
GOLDEN = Path(__file__).parent / "fixtures/capture/prompt.json"
PLIST = Path(__file__).resolve().parents[1] / "com.ben.kairo-capture-worker.plist"

NOTE = "lina moreau, a nordlys, très pote de camille ma sœur, edhec, m'a referral pour un stage"
CONTEXT = {
    "today_iso": "2026-10-13",
    "today_label": "mardi 13 octobre 2026",
    "roster": "- Paul Martin — Trader (slug: paul-martin)",
    "tags": "edhec, quant",
}
ANSWER = {"first_name": "Lina", "last_name": "Moreau", "organizations": [{"name": "Nordlys"}]}


class FakeModel(llm.LLMClient):
    """Un modèle scripté : compte ses appels comme un vrai client, sans réseau."""

    def __init__(self, answer: object = ANSWER, *, billed: bool, fail: Exception | None = None):
        super().__init__(model="claude-haiku-5-5")
        self.billed, self.name = billed, ("sdk" if billed else "claude-cli")
        self.answer, self.fail = answer, fail
        self.seen: list[tuple[str, str, int]] = []
        self.schemas: list[dict | None] = []

    def _call(self, system: str, user: str, max_out: int, schema: dict | None) -> Completion:
        self.seen.append((system, user, max_out))
        self.schemas.append(schema)
        if self.fail:
            raise self.fail
        text = self.answer if isinstance(self.answer, str) else json.dumps(self.answer)
        return Completion(text=text, input_tokens=5200, output_tokens=310, cost_usd=0.0006)


class PromptTests(unittest.TestCase):
    def test_the_worker_reads_the_same_prompt_as_gemini(self) -> None:
        """Fichier témoin écrit par l'app (`capture-fallback.test.mts`) : une règle changée
        d'un côté casse ce test tant qu'elle n'est pas reportée ici."""
        golden = json.loads(GOLDEN.read_text(encoding="utf-8"))
        self.assertEqual(capture_extract.system_prompt(golden["context"]), golden["system"])

    def test_an_empty_network_is_said_not_left_blank(self) -> None:
        prompt = capture_extract.system_prompt({**CONTEXT, "roster": "", "tags": ""})
        self.assertIn("Tags existants : (aucun)", prompt)
        self.assertIn("Contacts existants :\n(aucun)", prompt)

    def test_no_schema_is_imposed_on_the_api_the_prompt_carries_it(self) -> None:
        """La sortie structurée de l'API admet 16 champs « valeur ou vide » par requête ; la
        fiche en compte 18 (400 « Schema is too complex »). Comme Gemini, le modèle répond en
        JSON sur consigne : le schéma est dans le prompt, pas dans la requête."""
        model = FakeModel(billed=True)
        capture_extract.extract(model, {"note": NOTE, **CONTEXT})

        self.assertEqual(model.schemas, [None])
        unions = json.dumps(capture_extract.SCHEMA).count('["string", "null"]')
        self.assertGreater(unions, 16)


class CaptureJobTests(unittest.TestCase):
    def setUp(self) -> None:
        env = {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "50"}
        self.patches = [mock.patch.dict(os.environ, env)]
        for p in self.patches:
            p.start()
        os.environ.pop("KAIRO_CAPTURE_PUBLIC", None)
        self.store = {
            "kairo_users": [{"id": "u1", "email": EXT}, {"id": "u0", "email": OWNER}],
            "subscription": [{"user_id": "u1", "plan": plans.PRO, "status": "active"}],
            "llm_quota": [],
            "llm_usage": [],
            "llm_job": [],
        }
        self.db = FakeDb(self.store)
        self.logs: list[str] = []

    def tearDown(self) -> None:
        for p in reversed(self.patches):
            p.stop()

    def _job(self, user: str = "u1", backend: str = routing.SDK, age_s: int = 3, **extra) -> dict:
        job = {
            "id": f"job-{len(self.store['llm_job'])}",
            "user_id": user,
            "kind": "capture_extract",
            "payload": {"note": NOTE, **CONTEXT},
            "backend": backend,
            "status": "queued",
            "attempts": 0,
            "result": None,
            "created_at": (datetime.now(UTC) - timedelta(seconds=age_s)).isoformat(),
            **extra,
        }
        self.store["llm_job"].append(job)
        return job

    def _run(self, job: dict, model: FakeModel, backend: str | None = None) -> str:
        email = OWNER if job["user_id"] == "u0" else EXT
        wanted = routing.SDK if model.billed else routing.CLI
        with mock.patch.object(
            routing, "resolve_for_user", return_value=routing.Route(email, wanted, model, [])
        ):
            return llm_worker.run_job(self.db, job, backend or wanted, log=self.logs.append)

    def _usage(self, n: int, kind: str = "capture_extract") -> None:
        today = datetime.now(UTC).replace(day=1, hour=0, minute=0, second=1, microsecond=0)
        self.store["llm_usage"] += [
            {
                "user_id": "u1",
                "kind": kind,
                "items": 1,
                "cost_usd": 0.001,
                "created_at": today.isoformat(),
            }
            for _ in range(n)
        ]

    # --- un autre compte : l'API, comptée --------------------------------------------------

    def test_another_account_is_read_by_the_billed_worker_and_gets_its_extraction(self) -> None:
        job, model = self._job(), FakeModel(billed=True)

        self.assertEqual(self._run(job, model), "done")

        self.assertEqual(job["status"], "done")
        self.assertEqual(job["result"], {"extraction": ANSWER, "model": "claude-haiku-5-5"})
        system, user, max_out = model.seen[0]
        self.assertEqual(system, capture_extract.system_prompt(CONTEXT))
        self.assertEqual((user, max_out), (NOTE, capture_extract.MAX_OUTPUT_TOKENS))
        # L'écran relit la note avec la réponse (citations vérifiées) : elle reste jusqu'à
        # ce qu'il ferme le job.
        self.assertEqual(job["payload"]["note"], NOTE)

    def test_the_call_is_counted_against_the_account(self) -> None:
        job = self._job()
        self._run(job, FakeModel(billed=True))

        (row,) = self.store["llm_usage"]
        self.assertEqual(
            (row["user_id"], row["job_id"], row["kind"], row["items"], row["backend"]),
            ("u1", job["id"], "capture_extract", 1, "sdk"),
        )
        self.assertEqual((row["input_tokens"], row["output_tokens"]), (5200, 310))

    def test_the_quota_of_the_plan_is_checked_before_the_call(self) -> None:
        self._usage(plans.LIMITS[plans.PRO]["capture_extractions_per_month"])
        job, model = self._job(), FakeModel(billed=True)

        self.assertEqual(self._run(job, model), "failed")

        self.assertEqual(model.seen, [])
        self.assertEqual((job["status"], job["result"]["reason"]), ("failed", "quota"))
        # L'écran dit QUAND les lectures reviennent : le 1er du mois suivant.
        back = datetime.fromisoformat(job["result"]["retry_at"])
        self.assertEqual((back.day, back > datetime.now(UTC)), (1, True))

    def test_other_ai_work_does_not_eat_the_capture_quota(self) -> None:
        self._usage(40, kind="rescore")
        self.assertEqual(self._run(self._job(), FakeModel(billed=True)), "done")

    def test_without_a_subscription_the_note_is_not_read(self) -> None:
        self.store["subscription"].clear()
        job, model = self._job(), FakeModel(billed=True)

        self.assertEqual(self._run(job, model), "failed")

        self.assertEqual(model.seen, [])
        # Rien à attendre : l'écran dit que la lecture est réservée aux abonnés.
        self.assertEqual(job["result"], {"reason": "subscription"})

    def test_the_global_cap_stops_every_paid_call(self) -> None:
        os.environ["KAIRO_SPEND_CAP_USD"] = "0"
        job, model = self._job(), FakeModel(billed=True)

        self.assertEqual(self._run(job, model), "failed")

        self.assertEqual(model.seen, [])
        self.assertEqual(job["result"], {"reason": "cap"})

    def test_the_monthly_cap_of_the_account_stops_its_calls(self) -> None:
        self.store["llm_quota"].append({"user_id": "u1", "monthly_usd": 0})
        job, model = self._job(), FakeModel(billed=True)

        self._run(job, model)

        self.assertEqual((model.seen, job["result"]["reason"]), ([], "quota"))

    def test_the_service_switch_closes_the_capture_for_public_accounts_only(self) -> None:
        os.environ["KAIRO_CAPTURE_PUBLIC"] = "0"
        closed, model = self._job(), FakeModel(billed=True)
        self._run(closed, model)
        self.assertEqual((model.seen, closed["result"]), ([], {"reason": "closed"}))

        owner = self._job(user="u0", backend=routing.CLI)
        self.assertEqual(self._run(owner, FakeModel(billed=False)), "done")

    # --- le propriétaire : son abonnement, jamais l'API -------------------------------------

    def test_the_owner_is_read_on_his_subscription_and_nothing_is_billed(self) -> None:
        self._usage(500)  # aucun quota ne le concerne
        os.environ["KAIRO_SPEND_CAP_USD"] = "0"
        job, model = self._job(user="u0", backend=routing.CLI), FakeModel(billed=False)

        self.assertEqual(self._run(job, model), "done")

        self.assertEqual(job["result"]["extraction"], ANSWER)
        self.assertEqual(len(self.store["llm_usage"]), 500)

    def test_a_job_never_runs_on_the_wrong_worker(self) -> None:
        owner_job, model = self._job(user="u0", backend=routing.CLI), FakeModel(billed=True)
        self.assertEqual(self._run(owner_job, model, backend=routing.SDK), "failed")
        other_job = self._job(backend=routing.SDK)
        self.assertEqual(self._run(other_job, model, backend=routing.CLI), "failed")

        self.assertEqual(model.seen, [])
        self.assertEqual(owner_job["result"], {"reason": "error"})

    def test_the_owner_mac_without_claude_fails_now_instead_of_waiting_half_an_hour(self) -> None:
        job = self._job(user="u0", backend=routing.CLI)
        with mock.patch.object(
            routing, "resolve_for_user", side_effect=routing.BackendUnavailable("CLI absente")
        ):
            status = llm_worker.run_job(self.db, job, routing.CLI, log=self.logs.append)

        self.assertEqual((status, job["status"]), ("failed", "failed"))
        self.assertEqual(job["result"], {"reason": "error"})

    # --- quelqu'un attend devant son écran --------------------------------------------------

    def test_a_note_nobody_waits_for_any_more_is_not_read(self) -> None:
        job, model = self._job(age_s=capture_extract.STALE_AFTER_S + 5), FakeModel(billed=True)

        self.assertEqual(self._run(job, model), "failed")

        self.assertEqual(model.seen, [])
        self.assertEqual((job["result"], job["payload"]), ({"reason": "expired"}, {}))

    def test_a_job_closed_by_the_account_during_the_call_gets_no_extraction(self) -> None:
        job = self._job()

        class ClosedMeanwhile(FakeModel):
            def _call(inner, system, user, max_out, schema):  # noqa: N805
                job.update(status="failed", payload={}, result=None)  # capture_job_close
                return super()._call(system, user, max_out, schema)

        self._run(job, ClosedMeanwhile(billed=True))

        self.assertEqual((job["status"], job["payload"], job["result"]), ("failed", {}, None))
        self.assertEqual(len(self.store["llm_usage"]), 1)  # l'appel a eu lieu : il est compté

    def test_a_model_failure_is_said_once_and_not_retried_later(self) -> None:
        class Overloaded(RuntimeError):
            status_code = 529

        job, model = self._job(), FakeModel(billed=True, fail=Overloaded("overloaded"))

        self.assertEqual(self._run(job, model), "failed")

        self.assertEqual((job["status"], job["result"]), ("failed", {"reason": "error"}))
        # De la panne, la file garde le type et le statut — jamais le message (voir plus bas).
        self.assertEqual(job["last_error"], "Overloaded 529")

    def test_what_a_failure_quotes_never_reaches_a_log_or_the_queue(self) -> None:
        """Le backend CLI cite la sortie de `claude` dans ses erreurs (« sortie non JSON
        ('…') ») : c'est la réponse du modèle, donc des noms tirés de la note."""
        leak = RuntimeError('claude : sortie non JSON (\'{"first_name": "Lina", "last_na\')')
        job = self._job(user="u0", backend=routing.CLI)

        self._run(job, FakeModel(billed=False, fail=leak))

        self.assertEqual(job["last_error"], "RuntimeError")
        self.assertNotIn("lina", " ".join(self.logs).lower())

    def test_a_routing_refusal_never_names_the_account(self) -> None:
        job = self._job()
        refusal = routing.RoutingError(f"backend imposé : interdit (sdk pour {EXT})")
        with mock.patch.object(routing, "resolve_for_user", side_effect=refusal):
            llm_worker.run_job(self.db, job, routing.SDK, log=self.logs.append)

        said = f"{job['last_error']} {' '.join(self.logs)}"
        self.assertNotIn(EXT, said)
        self.assertIn("[compte]", job["last_error"])

    def test_the_note_keeps_its_own_slot_so_a_long_scoring_pass_does_not_hold_it(self) -> None:
        """Le budget global d'appels (deux à la fois) est tenu par les passes de notation :
        la note de quelqu'un qui attend ne fait pas la queue derrière elles."""
        job, model = self._job(), FakeModel(billed=True)
        self._run(job, model)

        self.assertEqual(model.limiter_config.slots, 1)
        self.assertTrue(model.limiter_config.lock_dir.endswith("capture"))

    def test_an_answer_that_is_not_an_object_is_a_failure_not_an_extraction(self) -> None:
        for answer in ("Voici la fiche demandée.", "[1, 2]"):
            job = self._job()
            self._run(job, FakeModel(answer, billed=True))
            self.assertEqual((job["status"], job["result"]), ("failed", {"reason": "error"}))

    def test_an_answer_that_forgot_its_closing_braces_is_read(self) -> None:
        """Vu aux essais réels du 13/10 (claude-haiku-5-5, une lecture sur cinq) : la fiche
        recopiée sous « type / properties », une accolade fermante en moins. Le worker remet
        ce qui manque à la fin ; c'est l'app qui retire l'emballage (`parseExtraction`)."""
        fiche = {**ANSWER, "suggested_tags": ["nordlys"]}
        wrapped = '{"type":"object","additionalProperties":false,"properties":' + json.dumps(fiche)
        job = self._job()
        self.assertEqual(self._run(job, FakeModel(wrapped, billed=True)), "done")
        self.assertEqual(job["result"]["extraction"]["properties"], fiche)

    def test_an_answer_cut_short_is_never_closed_into_a_partial_fiche(self) -> None:
        """Refermer ne vaut que pour une fiche entière : coupée après sa première
        organisation, la réponse ferait un JSON « valide » — sans la suite de la fiche."""
        whole = json.dumps({**ANSWER, "suggested_tags": ["nordlys"]})
        cut = whole[: whole.index("}") + 1]  # s'arrête après la première organisation
        for partial in (cut, '{"type":"object","properties":' + cut, whole[:-12]):
            job = self._job()
            self._run(job, FakeModel(partial, billed=True))
            self.assertEqual((job["status"], job["result"]), ("failed", {"reason": "error"}))

    def test_a_json_broken_elsewhere_stays_a_failure(self) -> None:
        for broken in ('{"first_name": "Lina", "last_name": }', '{"first_name": "Lina'):
            job = self._job()
            self._run(job, FakeModel(broken, billed=True))
            self.assertEqual((job["status"], job["result"]), ("failed", {"reason": "error"}))

    def test_an_answer_wrapped_in_a_code_block_is_read(self) -> None:
        job = self._job(user="u0", backend=routing.CLI)
        self._run(job, FakeModel(f"```json\n{json.dumps(ANSWER)}\n```", billed=False))
        self.assertEqual(job["result"]["extraction"], ANSWER)

    def test_a_job_taken_by_another_worker_is_left_alone(self) -> None:
        job, model = self._job(status="running"), FakeModel(billed=True)
        self.assertEqual(self._run(job, model), "skipped")
        self.assertEqual(model.seen, [])

    def test_a_payload_without_a_note_is_refused(self) -> None:
        job, model = self._job(payload={"note": "  ", **CONTEXT}), FakeModel(billed=True)
        self._run(job, model)
        self.assertEqual((model.seen, job["result"]), ([], {"reason": "error"}))

    def test_the_note_is_in_no_log_and_in_no_error(self) -> None:
        for model in (FakeModel(billed=True), FakeModel(billed=True, fail=RuntimeError("panne"))):
            job = self._job()
            self._run(job, model)
            said = " ".join([*self.logs, str(job.get("last_error") or "")]).lower()
            for word in ("lina", "moreau", "nordlys", "camille", EXT):
                self.assertNotIn(word, said)


class CaptureLaneTests(unittest.TestCase):
    """La voie rapide : quelqu'un attend devant son écran, une longue passe ne doit pas le
    faire patienter."""

    def setUp(self) -> None:
        self.store = {"llm_job": []}
        self.db = FakeDb(self.store)
        self.db.rpcs = {"capture_job_purge": lambda _p: 3}

    def _job(self, **over) -> dict:
        job = {
            "id": f"j{len(self.store['llm_job'])}",
            "user_id": "u1",
            "kind": "capture_extract",
            "backend": routing.SDK,
            "status": "queued",
            "created_at": datetime.now(UTC).isoformat(),
            **over,
        }
        self.store["llm_job"].append(job)
        return job

    def test_the_lane_takes_the_waiting_notes_of_its_backend_and_nothing_else(self) -> None:
        mine = self._job()
        self._job(kind="rescore")
        self._job(backend=routing.CLI)
        self._job(status="done")

        self.assertEqual(llm_worker.pick_capture_jobs(self.db, routing.SDK), [mine])

    def test_the_main_loop_leaves_the_notes_to_the_lane(self) -> None:
        self._job(run_after="2000-01-01T00:00:00+00:00")
        rescore = self._job(kind="rescore", run_after="2000-01-01T00:00:00+00:00")
        stop, lane_up, ran, lane_client = threading.Event(), threading.Event(), [], object()

        def run(_client, job, _backend, **_k):
            ran.append(job["id"])
            stop.set()
            return "done"

        def lane(client, backend, **_k):
            self.assertEqual((client, backend), (lane_client, routing.SDK))
            lane_up.set()

        with (
            mock.patch.object(llm_worker, "run_job", side_effect=run),
            mock.patch.object(llm_worker, "serve_captures", side_effect=lane),
            mock.patch.object(llm_worker, "requeue_stale", return_value=0),
            mock.patch.object(llm_worker, "enqueue_daily", return_value=0),
        ):
            llm_worker.serve(
                self.db,
                routing.SDK,
                interval=0,
                limit=5,
                stop=stop,
                log=lambda _m: None,
                capture_client=lane_client,
            )

        self.assertEqual(ran, [rescore["id"]])
        self.assertTrue(lane_up.wait(2), "la voie rapide n'a pas démarré")

    def test_without_its_lane_a_worker_reads_the_notes_in_its_main_loop(self) -> None:
        """`--once` sur le Mac (toutes les 30 min) : pas de voie rapide, les notes en file y
        passent comme les autres jobs — celles que personne n'attend plus sont alors fermées."""
        note = self._job(run_after="2000-01-01T00:00:00+00:00")
        self.assertEqual(llm_worker.pick_jobs(self.db, routing.SDK, 20), [note])

    def test_the_lane_runs_until_asked_to_stop_and_sweeps_old_notes(self) -> None:
        job, stop, ran, logs = self._job(), threading.Event(), [], []

        def run(client, picked, backend, **_k):
            ran.append((picked["id"], backend))
            picked["status"] = "done"
            stop.set()
            return "done"

        serve = llm_worker.serve_captures
        with mock.patch.object(llm_worker, "run_capture_job", side_effect=run):
            serve(self.db, routing.SDK, interval=0.01, stop=stop, log=logs.append)

        self.assertEqual(ran, [(job["id"], routing.SDK)])
        self.assertTrue(any("3 note(s)" in line for line in logs), logs)

    def test_a_database_hiccup_does_not_kill_the_lane(self) -> None:
        stop, logs, calls = threading.Event(), [], []

        def pick(*_a, **_k):
            calls.append(1)
            if len(calls) == 1:
                raise RuntimeError("réseau")
            stop.set()
            return []

        serve = llm_worker.serve_captures
        with (
            mock.patch.object(llm_worker, "pick_capture_jobs", side_effect=pick),
            mock.patch.object(llm_worker, "lane_has_work", return_value=True),
        ):
            serve(self.db, routing.SDK, interval=0.01, stop=stop, log=logs.append)

        self.assertEqual(len(calls), 2)
        self.assertTrue(any("réseau" in line for line in logs))


class CaptureLaneIdleTests(unittest.TestCase):
    """Au repos, la voie rapide ne fait qu'une sonde (egress du plan Free, 15/11)."""

    def test_an_empty_queue_costs_one_probe_and_no_pick(self) -> None:
        stop, probes = threading.Event(), []

        def probe(*_a, **_k):
            probes.append(1)
            if len(probes) >= 3:
                stop.set()
            return False

        with (
            mock.patch.object(llm_worker, "purge_captures", lambda *_a, **_k: 0),
            mock.patch.object(llm_worker, "lane_has_work", side_effect=probe),
            mock.patch.object(llm_worker, "pick_capture_jobs") as pick,
            mock.patch.object(llm_worker, "pick_cv_jobs") as cv,
            mock.patch.object(llm_worker, "pick_lab_jobs") as lab,
        ):
            llm_worker.serve_captures(
                object(), routing.SDK, interval=0.0, idle=0.0, stop=stop, log=lambda *_: None
            )
        self.assertEqual(len(probes), 3)
        pick.assert_not_called()
        cv.assert_not_called()
        lab.assert_not_called()

    def test_the_probe_covers_every_kind_of_the_lane(self) -> None:
        kinds = llm_worker.lane_kinds()
        for kind in (
            *llm_worker.FAST_LANES,
            llm_worker.cv_sheet.KIND,
            llm_worker.cv_chat.KIND,
            llm_worker.cv_jury.KIND,
            llm_worker.lab_worker.KIND,
            llm_worker.interview_reference.KIND,
        ):
            self.assertIn(kind, kinds)


class OwnerLaunchAgentTests(unittest.TestCase):
    """Le compte du propriétaire est lu par SON abonnement : il faut un worker allumé sur son
    Mac. Installé par Cowork ; ces tests tiennent ce que le fichier promet, sans rien installer."""

    def setUp(self) -> None:
        self.agent = plistlib.loads(PLIST.read_bytes())

    def test_it_serves_only_the_capture_on_the_subscription_continuously(self) -> None:
        args = self.agent["ProgramArguments"]
        self.assertEqual(args[-4:], ["llm_worker.py", "--backend", "claude-cli", "--captures"])
        self.assertNotIn("sdk", args)
        self.assertNotIn("--once", args)

    def test_it_is_restarted_when_it_stops_without_spinning(self) -> None:
        self.assertIs(self.agent["KeepAlive"], True)
        self.assertIs(self.agent["RunAtLoad"], True)
        self.assertGreaterEqual(self.agent["ThrottleInterval"], 10)

    def test_it_carries_no_secret_and_no_address(self) -> None:
        self.assertEqual(
            sorted(self.agent["EnvironmentVariables"]),
            ["ALLOWED_EMAIL", "HOME", "KAIRO_SECRETS_FROM_BWS", "PATH", "PYTHONUNBUFFERED"],
        )
        self.assertNotIn("@", PLIST.read_text(encoding="utf-8"))

    def test_its_log_is_where_the_other_kairo_agents_write(self) -> None:
        for key in ("StandardOutPath", "StandardErrorPath"):
            self.assertIn("/Library/Logs/kairo/capture-worker.", self.agent[key])

    def test_a_template_that_was_not_filled_uses_the_owner_resolved_by_the_database(
        self,
    ) -> None:
        """L'adresse du modèle n'est plus une dépendance : db.get_client résout le propriétaire
        par kairo_owner_id(), puis la voie Capture peut démarrer."""
        placeholder = self.agent["EnvironmentVariables"]["ALLOWED_EMAIL"]
        argv = ["llm_worker.py", "--backend", "claude-cli", "--captures"]
        client = object()
        with (
            mock.patch.dict(os.environ, {"ALLOWED_EMAIL": placeholder}),
            mock.patch("sys.argv", argv),
            mock.patch.object(llm_worker, "load_dotenv"),
            mock.patch.object(llm_worker.db, "get_client", return_value=client) as get_client,
            mock.patch.object(llm_worker, "serve_captures") as serve,
        ):
            llm_worker.main()
        get_client.assert_called_once_with()
        self.assertIs(serve.call_args.args[0], client)


if __name__ == "__main__":
    unittest.main()
