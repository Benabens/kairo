"""Copilote pour tous les comptes — le worker `sdk` (Railway) : le profil vient de la base,
le modèle est payé par Kairo, donc compté et borné par le plan du compte.

Ce que ces tests tiennent : rien du Mac ni du profil local ne sert un autre compte ; sans
profil la tâche dit pourquoi ; hors budget (quota du plan, plafond du compte, plafond global,
clé absente) le formulaire est rempli quand même, par les règles — jamais d'impasse.
Faux client Supabase en mémoire, faux modèle : aucun réseau.
"""

from __future__ import annotations

import contextlib
import copy
import io
import json
import os
import unittest
from datetime import UTC, datetime
from unittest import mock

import copilot_worker as worker
from scoring import llm as llm_mod
from scoring import plans
from tests import test_copilot_fill_all as hrt
from tests.fakes import FakeDb
from tests.test_copilot_worker import NetworkDb, store

ALICE, RUN, APP = "user-alice", "run-1", "app-1"
TASK = {"id": "task-9", "user_id": ALICE, "run_id": RUN, "kind": "resolve", "input": {"step": 0}}
NOW = datetime(2026, 10, 12, 9, 0, tzinfo=UTC)
MONTH = "2026-10-01"
# « Will you now, or in the future, require visa sponsorship… » (poste à Londres et New York).
SPONSORSHIP = "question_69651302"
# Le profil candidat tel que Réglages l'enregistre (app/src/lib/apply-profile.ts).
BASE_PROFILE = {
    "identity": {
        "first_name": "Alice",
        "last_name": "Durand",
        "email": "alice@example.org",
        "phone": "+33 6 12 34 56 78",
        "city": "Lyon",
        "country": "FR",
    },
    "links": {"linkedin": "https://www.linkedin.com/in/alice-durand"},
    "education": {
        "school": "INSA Lyon",
        "degree": "Bachelor",
        "field": "Computer Science",
        "start_year": 2024,
        "graduation_year": 2027,
        # Un fait que le formulaire demande dans d'autres mots (« Where did you attend high
        # school? » : une liste de régions) : c'est lui que le modèle lit.
        "high_school_country": "France",
    },
    "documents": {"cv_general": "cv.pdf"},
    # Glissé dans la partie en clair : jamais lu (les sensibles ne viennent que du chiffré).
    "eeo": {"gender": "marque-espionne"},
}


class Model(hrt.Model):
    """Le faux modèle, avec le compteur d'un client facturé."""

    model, billed = "claude-haiku-5-5", True

    def __init__(self, *a, cost: float = 0.002, **k) -> None:
        super().__init__(*a, **k)
        self.stats, self._cost = llm_mod.Stats(), cost

    def complete(self, system: str, user: str, _max: int = 0, schema=None) -> str:
        self.stats.calls += 1
        self.stats.input_tokens += 4000
        self.stats.output_tokens += 300
        self.stats.cost_usd += self._cost
        return super().complete(system, user, _max, schema)


def rows(**more) -> dict:
    """La base d'Alice : une candidature sur le formulaire de HRT, son profil candidat."""
    base = store()
    base["copilot_run"][0].update(user_id=ALICE, survey=copy.deepcopy(hrt.SURVEY), form_url=hrt.URL)
    base["application"][0]["user_id"] = ALICE
    base["my_opportunity"][0].update(
        title="Data Scientist Intern - 2027",
        company="Hudson River Trading",
        location="London, United Kingdom; New York, NY, United States",
        url="https://www.hudsonrivertrading.com/hrt-job/data-scientist-intern-2027/?gh_jid=8257369",
        source="ats:greenhouse:wehrtyou",
    )
    base["apply_profile"] = [{"user_id": ALICE, "data": copy.deepcopy(BASE_PROFILE), "answers": []}]
    base["subscription"] = [{"user_id": ALICE, "plan": "pro", "status": "active", "limits": None}]
    base.update(more)
    return base


def fields(db: FakeDb) -> dict[str, dict]:
    return {f["key"]: f for f in db.store["application"][0]["dossier"]["fields"]}


class _Cloud(unittest.TestCase):
    def setUp(self) -> None:
        worker._EDUCATION.clear()
        self.addCleanup(worker._EDUCATION.clear)
        self.models: list[Model] = []

    def prompts(self) -> list[str]:
        return [p for m in self.models for p in m.prompts]

    def one_pass(self, db: FakeDb, *, paid=True, key=None, tasks=(TASK,), env=None):
        """Une passe du worker `sdk` sur la file ; rend ce que chaque tâche a gardé."""
        queue = _Queue(db, *tasks)

        def client():
            # Comme en vrai : un client neuf par tâche (ses compteurs sont ceux de la tâche).
            if not paid:
                return None
            self.models.append(Model(hrt.READINGS))
            return self.models[-1]

        account = worker.cloud_account(key=key, client=client, now=lambda: NOW)

        def no_local_profile():
            raise AssertionError("le profil local de Ben ne sert jamais un autre compte")

        with (
            mock.patch.object(worker.prof, "load_profile", no_local_profile),
            mock.patch.object(worker, "fetch_schema", lambda _t, _j: hrt.SCHEMA),
            mock.patch.object(worker, "fetch_education", lambda _t, _n: hrt.LISTS),
            mock.patch.dict(os.environ, env or {}, clear=False),
        ):
            done = worker.run_once(
                lambda _user: db, "sdk", "railway:sdk", account=account, log=self.logs.append
            )
        self.assertEqual(done, len(tasks))
        return queue.closed

    logs: list[str]

    def run(self, result=None):  # un journal neuf par test
        self.logs = []
        return super().run(result)


class _Queue:
    """La file : `copilot_task_claim` rend une tâche à la fois ; le reste va à la base."""

    def __init__(self, db: FakeDb, *tasks: dict) -> None:
        self.waiting, self.closed = [dict(t) for t in tasks], []
        table, queue = db.table, self

        def rpc(name, _params):
            if name != "copilot_task_claim":
                raise RuntimeError(f"RPC absente de cette base : {name}")
            return mock.Mock(
                execute=lambda: mock.Mock(data=[queue.waiting.pop(0)] if queue.waiting else [])
            )

        def tabled(name):
            if name != "copilot_task":
                return table(name)

            class _Update:
                def update(self, values):
                    queue.closed.append(values)
                    return mock.Mock(eq=lambda *_a: mock.Mock(execute=lambda: None))

            return _Update()

        db.rpc, db.table = rpc, tabled


class ProfileFromTheBaseTests(_Cloud):
    def test_a_public_account_is_filled_from_its_own_profile_in_the_base(self) -> None:
        db = NetworkDb(rows())
        (closed,) = self.one_pass(db)
        self.assertEqual(closed["status"], "done")
        f = fields(db)
        self.assertEqual(f["first_name"]["value"], "Alice")
        self.assertEqual(f["email"]["value"], "alice@example.org")
        self.assertEqual(f["page:school--0"]["source"], "profile:education.school")

    def test_no_candidate_profile_says_so_instead_of_an_empty_form(self) -> None:
        db = NetworkDb(rows(apply_profile=[]))
        (closed,) = self.one_pass(db)
        self.assertEqual(closed["status"], "failed")
        self.assertTrue(closed["message"].startswith("no_profile"), closed["message"])
        self.assertEqual(self.prompts(), [])

    def test_sealed_answers_come_only_from_the_sealed_part(self) -> None:
        from apply import sealed

        key = bytes(range(32))
        needs = {"authorized": "no", "sponsorship_required": "yes"}
        secret = sealed.seal({"work_authorization": {"GB": needs, "US": needs}}, ALICE, key)
        db = NetworkDb(rows(apply_profile_secret=[{"user_id": ALICE, "sealed": secret}]))
        self.one_pass(db, key=key)
        dossier = json.dumps(db.store["application"][0]["dossier"])
        # La section `eeo` glissée en clair dans le profil n'est jamais lue.
        self.assertNotIn("marque-espionne", dossier)
        visa = fields(db)[SPONSORSHIP]
        self.assertEqual((visa["kind"], visa["value"]), ("sensitive", "Yes"))

    def test_an_unreadable_sealed_part_leaves_those_questions_to_the_person(self) -> None:
        db = NetworkDb(rows(apply_profile_secret=[{"user_id": ALICE, "sealed": "v1:illisible"}]))
        (closed,) = self.one_pass(db, key=None)
        self.assertEqual(closed["status"], "done")
        self.assertIn(fields(db)[SPONSORSHIP]["value"], (None, ""))
        self.assertEqual(fields(db)["first_name"]["value"], "Alice")

    def test_another_account_never_sees_this_profile(self) -> None:
        base = rows()
        base["apply_profile"].append(
            {"user_id": "user-bob", "data": {"identity": {"first_name": "Bob"}}, "answers": []}
        )
        db = NetworkDb(base)
        self.one_pass(db)
        self.assertEqual(fields(db)["first_name"]["value"], "Alice")


class BudgetTests(_Cloud):
    def ledger(self, *application_ids: str) -> list[dict]:
        return [{"user_id": ALICE, "application_id": a, "month": MONTH} for a in application_ids]

    def test_within_the_plan_the_model_answers_and_the_application_is_counted_once(self) -> None:
        db = NetworkDb(rows())
        first, second = self.one_pass(db, tasks=(TASK, {**TASK, "id": "task-10"}))
        self.assertEqual(first["result"]["budget"], "ok")
        self.assertEqual(fields(db)[hrt.WHERE_SCHOOL]["source"], "llm:choice")
        # Une candidature = une unité du quota, quel que soit le nombre de relevés.
        self.assertEqual(db.store["copilot_dossier"], self.ledger(APP))
        usage = db.store["llm_usage"]
        self.assertEqual(
            [(u["user_id"], u["kind"], u["backend"], u["model"]) for u in usage],
            [(ALICE, "copilot", "sdk", "claude-haiku-5-5")] * len(usage),
        )
        self.assertEqual(first["result"]["llm"], {"calls": 1, "cost_usd": 0.002})
        # Chaque appel payé est écrit (la dépense est réelle), mais la candidature n'entre
        # qu'une fois dans le quota : `items` vaut 1 au premier relevé, 0 ensuite.
        self.assertEqual(second["status"], "done")
        self.assertEqual([u["items"] for u in usage], [1, 0][: len(usage)])
        self.assertAlmostEqual(sum(u["cost_usd"] for u in usage), 0.002 * len(usage))

    def test_over_the_plan_quota_the_form_is_still_filled_by_the_rules(self) -> None:
        limit = plans.LIMITS[plans.PRO]["apply_dossiers_per_month"]
        others = [f"other-{i}" for i in range(limit)]
        db = NetworkDb(rows(copilot_dossier=self.ledger(*others)))
        (closed,) = self.one_pass(db)
        self.assertEqual((closed["status"], closed["result"]["budget"]), ("done", "quota"))
        self.assertEqual(self.prompts(), [])
        f = fields(db)
        self.assertEqual(f["first_name"]["value"], "Alice")
        self.assertNotEqual(f[hrt.WHERE_SCHOOL].get("source"), "llm:choice")
        self.assertEqual(len(db.store["copilot_dossier"]), limit)
        self.assertEqual(db.store.get("llm_usage", []), [])

    def test_an_application_already_counted_keeps_the_model(self) -> None:
        limit = plans.LIMITS[plans.PRO]["apply_dossiers_per_month"]
        counted = self.ledger(APP, *[f"other-{i}" for i in range(limit - 1)])
        db = NetworkDb(rows(copilot_dossier=counted))
        (closed,) = self.one_pass(db)
        self.assertEqual(closed["result"]["budget"], "ok")
        self.assertEqual(len(self.prompts()), 1)

    def test_last_month_does_not_count(self) -> None:
        old = [
            {"user_id": ALICE, "application_id": f"o{i}", "month": "2026-09-01"} for i in range(9)
        ]
        db = NetworkDb(rows(copilot_dossier=old))
        (closed,) = self.one_pass(db)
        self.assertEqual(closed["result"]["budget"], "ok")

    def test_without_a_subscription_the_rules_still_fill_the_form(self) -> None:
        db = NetworkDb(rows(subscription=[]))
        (closed,) = self.one_pass(db)
        self.assertEqual((closed["status"], closed["result"]["budget"]), ("done", "subscription"))
        self.assertEqual(self.prompts(), [])
        self.assertEqual(fields(db)["first_name"]["value"], "Alice")
        self.assertEqual(db.store.get("llm_usage", []), [])

    def test_the_quota_of_another_account_is_not_mine(self) -> None:
        theirs = [
            {"user_id": "user-bob", "application_id": f"b{i}", "month": MONTH} for i in range(40)
        ]
        db = NetworkDb(rows(copilot_dossier=theirs))
        (closed,) = self.one_pass(db)
        self.assertEqual(closed["result"]["budget"], "ok")

    def test_the_spend_cap_of_the_account_means_rules_only(self) -> None:
        spent = [
            {
                "user_id": ALICE,
                "cost_usd": plans.SPEND_CAP_USD_PER_MONTH[plans.PRO],
                "created_at": "2026-10-03T08:00:00+00:00",
                "kind": "score",
                "items": 1,
            }
        ]
        db = NetworkDb(rows(llm_usage=spent))
        (closed,) = self.one_pass(db)
        self.assertEqual((closed["status"], closed["result"]["budget"]), ("done", "spend_cap"))
        self.assertEqual(self.prompts(), [])
        self.assertEqual(fields(db)["first_name"]["value"], "Alice")

    def test_the_global_cap_means_rules_only_for_everyone(self) -> None:
        db = NetworkDb(rows())
        (closed,) = self.one_pass(db, env={plans.GLOBAL_SPEND_CAP_ENV: "0"})
        self.assertEqual(closed["result"]["budget"], "global_cap")
        self.assertEqual(self.prompts(), [])

    def test_without_an_api_key_the_rules_still_fill_the_form(self) -> None:
        db = NetworkDb(rows())
        (closed,) = self.one_pass(db, paid=False)
        self.assertEqual((closed["status"], closed["result"]["budget"]), ("done", "unavailable"))
        self.assertEqual(fields(db)["first_name"]["value"], "Alice")
        self.assertEqual(db.store.get("copilot_dossier", []), [])

    def test_a_model_that_was_not_called_costs_no_quota(self) -> None:
        # Formulaire que les règles tranchent seules : rien à demander, rien à compter.
        base = rows()
        survey = base["copilot_run"][0]["survey"]
        survey["questions"] = [q for q in survey["questions"] if q["key"] == "first_name"]
        db = NetworkDb(base)
        (closed,) = self.one_pass(db)
        self.assertEqual(closed["result"]["llm"]["calls"], 0)
        self.assertEqual(db.store.get("copilot_dossier", []), [])
        self.assertEqual(db.store.get("llm_usage", []), [])

    def test_the_journal_carries_no_answer_and_no_address(self) -> None:
        db = NetworkDb(rows())
        (closed,) = self.one_pass(db)
        said = " ".join(self.logs) + json.dumps(closed)
        for secret in ("Alice", "alice@example.org", "INSA", "Lyon"):
            self.assertNotIn(secret, said)


class CommandLineTests(unittest.TestCase):
    def run_main(self, *argv: str, env: dict | None = None) -> tuple[str, list]:
        passes: list = []

        def run_once(_client_for, backend, _worker, *, account, stranded=None, log=print):
            # Le worker du cloud sait reprendre, par les règles seules, ce que le Mac du
            # propriétaire laisse en attente (`mac_fallback`).
            self.assertTrue(callable(stranded))
            passes.append((backend, account))
            return 0

        def no_local_profile():
            raise AssertionError("le worker du cloud ne lit jamais le profil local")

        out = io.StringIO()
        with (
            mock.patch("sys.argv", ["copilot_worker.py", *argv]),
            mock.patch.object(worker, "load_dotenv", lambda *_a, **_k: None),
            mock.patch.object(worker.prof, "load_profile", no_local_profile),
            mock.patch.object(worker, "run_once", run_once),
            mock.patch.object(worker.db, "get_client", lambda *_a: object()),
            mock.patch.dict(os.environ, env or {}, clear=False),
            contextlib.redirect_stdout(out),
        ):
            worker.main()
        return out.getvalue(), passes

    def test_the_cloud_worker_serves_the_billed_queue_without_any_local_file(self) -> None:
        out, passes = self.run_main("--backend", "sdk", "--once")
        self.assertEqual([b for b, _ in passes], ["sdk"])
        self.assertIn("sdk", out)

    def test_it_says_when_sensitive_answers_cannot_be_opened(self) -> None:
        with mock.patch.dict(os.environ, {"KAIRO_APPLY_PROFILE_KEY": ""}):
            out, _ = self.run_main("--backend", "sdk", "--once")
        self.assertIn("KAIRO_APPLY_PROFILE_KEY", out)


class WakefulnessTests(unittest.TestCase):
    """Le service ne reste éveillé que pour un remplissage qui vit vraiment."""

    def filling(self, updated_at: str, state: str = "review") -> bool:
        db = FakeDb({"copilot_run": [{"id": RUN, "state": state, "updated_at": updated_at}]})
        return worker._someone_is_filling(db, NOW)

    def test_a_run_that_moved_a_minute_ago_keeps_the_worker_awake(self) -> None:
        self.assertTrue(self.filling("2026-10-12T08:59:00+00:00"))

    def test_a_run_left_for_review_since_an_hour_does_not(self) -> None:
        self.assertFalse(self.filling("2026-10-12T08:00:00+00:00"))

    def test_a_finished_run_never_does(self) -> None:
        self.assertFalse(self.filling("2026-10-12T08:59:30+00:00", state="submitted"))


if __name__ == "__main__":
    unittest.main()


# --------------------------------------------------------------------------- #
# Le Mac du propriétaire ne répond pas (décision de Ben du 12/10)
# --------------------------------------------------------------------------- #
# Son compte est servi par son abonnement, sur son Mac (backend claude-cli) — jamais par l'API
# payante. Mac endormi : au bout de MAC_WAIT_SECONDS le worker du cloud remplit par les règles
# seules, SANS modèle ; la tâche le dit (`budget = mac_unreachable`).
BEN = "user-ben"
LATER = datetime(2026, 10, 12, 9, 0, 30, tzinfo=UTC)  # 30 s après la mise en file


def mac_task(**over) -> dict:
    return {
        "id": "task-mac",
        "user_id": BEN,
        "run_id": RUN,
        "kind": "resolve",
        "input": {"step": 0},
        "backend": "claude-cli",
        "status": "queued",
        "attempts": 0,
        "created_at": "2026-10-12T09:00:00+00:00",
        "started_at": None,
        "heartbeat_at": None,
        **over,
    }


def ben_rows(*tasks: dict, profile: bool = True) -> dict:
    """La base du propriétaire : le même formulaire, SON profil candidat en base (ou non)."""
    base = rows()
    base["copilot_run"][0]["user_id"] = BEN
    base["application"][0]["user_id"] = BEN
    base["apply_profile"] = (
        [{"user_id": BEN, "data": copy.deepcopy(BASE_PROFILE), "answers": []}] if profile else []
    )
    base["copilot_task"] = [dict(t) for t in tasks]
    return base


class MacUnreachableTests(unittest.TestCase):
    def setUp(self) -> None:
        worker._EDUCATION.clear()
        self.addCleanup(worker._EDUCATION.clear)
        self.logs: list[str] = []

    def cloud_pass(self, db: FakeDb, *, now=LATER, wait=20) -> int:
        """Une passe du worker du cloud : aucune tâche `sdk` en file, seules celles du Mac."""

        def never_a_model():
            raise AssertionError("le compte du propriétaire n'est jamais servi par l'API payante")

        def no_local_profile():
            raise AssertionError("le cloud ne lit jamais un fichier du Mac")

        db.rpc = lambda _name, _params: mock.Mock(execute=lambda: mock.Mock(data=[]))
        account = worker.cloud_account(key=None, client=never_a_model, now=lambda: now)
        stranded = worker.mac_fallback(key=None, wait=wait, now=lambda: now)
        with (
            mock.patch.object(worker.prof, "load_profile", no_local_profile),
            mock.patch.object(worker, "fetch_schema", lambda _t, _j: hrt.SCHEMA),
            mock.patch.object(worker, "fetch_education", lambda _t, _n: hrt.LISTS),
        ):
            return worker.run_once(
                lambda _user: db,
                "sdk",
                "railway:sdk",
                account=account,
                stranded=stranded,
                log=self.logs.append,
            )

    def test_a_task_the_mac_left_waiting_is_filled_by_rules_alone_and_says_so(self) -> None:
        db = NetworkDb(ben_rows(mac_task()))
        self.assertEqual(self.cloud_pass(db), 1)
        (task,) = db.store["copilot_task"]
        self.assertEqual(task["status"], "done")
        self.assertEqual(task["worker"], "railway:sdk")
        # Le panneau saura pourquoi il n'y a pas d'IA : un code, jamais une réponse.
        self.assertEqual(task["result"]["budget"], "mac_unreachable")
        self.assertEqual(task["result"]["llm"], {"calls": 0, "cost_usd": 0.0})
        f = fields(db)
        self.assertEqual(f["first_name"]["value"], "Alice")
        self.assertEqual(f["email"]["value"], "alice@example.org")
        # Rien de compté : ni dépense, ni unité du quota.
        self.assertEqual(db.store.get("llm_usage", []), [])
        self.assertEqual(db.store.get("copilot_dossier", []), [])

    def test_a_fresh_task_is_left_to_the_mac(self) -> None:
        db = NetworkDb(ben_rows(mac_task(created_at="2026-10-12T09:00:20+00:00")))  # 10 s
        self.assertEqual(self.cloud_pass(db), 0)
        self.assertEqual(db.store["copilot_task"][0]["status"], "queued")
        self.assertIsNone(db.store["application"][0]["dossier"])

    def test_a_mac_at_work_keeps_its_queue(self) -> None:
        # Une de ses tâches tourne depuis peu : il est réveillé, il prendra la suivante.
        running = mac_task(
            id="task-en-cours", status="running", heartbeat_at="2026-10-12T09:00:05+00:00"
        )
        db = NetworkDb(ben_rows(running, mac_task()))
        self.assertEqual(self.cloud_pass(db), 0)
        self.assertEqual([t["status"] for t in db.store["copilot_task"]], ["running", "queued"])

    def test_without_a_profile_in_the_base_the_task_waits_for_the_mac(self) -> None:
        # Son profil ne vit que sur son Mac : rien à écrire sans lui — et rien n'est refusé.
        db = NetworkDb(ben_rows(mac_task(), profile=False))
        self.assertEqual(self.cloud_pass(db), 0)
        (task,) = db.store["copilot_task"]
        self.assertEqual((task["status"], task.get("message")), ("queued", None))

    def test_a_task_the_mac_takes_first_is_not_served_twice(self) -> None:
        db = NetworkDb(ben_rows(mac_task()))
        table = db.table

        def racing(name):
            t = table(name)
            if name != "copilot_task":
                return t
            execute = t.execute

            def raced():
                result = execute()
                # Juste après que le cloud a vérifié « le Mac ne travaille pas » : il se réveille
                # et prend la tâche. La prise du cloud, conditionnelle, ne doit plus rien toucher.
                if t._update is None and ("status", "running") in t._filters:
                    db.store["copilot_task"][0].update(status="running", worker="mac:claude-cli")
                return result

            t.execute = raced
            return t

        db.table = racing
        self.assertEqual(self.cloud_pass(db), 0)
        self.assertEqual(db.store["copilot_task"][0]["worker"], "mac:claude-cli")
        self.assertIsNone(db.store["application"][0]["dossier"])

    def test_the_wait_is_twenty_seconds_unless_the_service_says_otherwise(self) -> None:
        self.assertEqual(worker.MAC_WAIT_SECONDS, 20)
        with mock.patch.dict(os.environ, {"KAIRO_COPILOT_MAC_WAIT_SECONDS": "45"}):
            db = NetworkDb(ben_rows(mac_task()))
            db.rpc = lambda _n, _p: mock.Mock(execute=lambda: mock.Mock(data=[]))
            claim = worker.mac_fallback(key=None, now=lambda: LATER)
            # 30 s d'attente : pas encore, à 45 s.
            self.assertIsNone(claim(db, lambda _u: db, "railway:sdk"))

    def test_when_the_mac_is_back_a_new_survey_brings_the_model_on_what_rules_left(self) -> None:
        """Ce que le panneau promet (« recharge cette page : l'IA complètera le reste »)."""
        db = NetworkDb(ben_rows(mac_task()))
        self.cloud_pass(db)
        by_rules = fields(db)
        left = [k for k, f in by_rules.items() if f.get("kind") == "unknown"]
        self.assertTrue(left, "le formulaire de référence doit laisser des questions aux règles")
        # La page est rechargée, Mac réveillé : un nouveau relevé, une tâche pour lui.
        db.store["copilot_task"].append(
            mac_task(id="task-retour", created_at="2026-10-12T09:05:00+00:00")
        )
        model = Model(hrt.READINGS)

        def claim(_name, params):
            waiting = [
                t
                for t in db.store["copilot_task"]
                if t["backend"] == params["p_backend"] and t["status"] == "queued"
            ]
            for t in waiting[:1]:
                t["status"] = "running"
            return mock.Mock(execute=lambda: mock.Mock(data=copy.deepcopy(waiting[:1])))

        db.rpc = claim
        with (
            mock.patch.object(worker.prof, "load_profile", lambda: hrt.told()),
            mock.patch.object(worker, "fetch_schema", lambda _t, _j: hrt.SCHEMA),
            mock.patch.object(worker, "fetch_education", lambda _t, _n: hrt.LISTS),
        ):
            done = worker.run_once(
                lambda _user: db,
                "claude-cli",
                "mac:claude-cli",
                account=worker.local_account({}, model),
                log=self.logs.append,
            )
        self.assertEqual(done, 1)
        self.assertTrue(model.prompts, "le modèle de l'abonnement est consulté au retour du Mac")
        after = fields(db)
        gained = [k for k in left if after[k].get("kind") != "unknown"]
        self.assertTrue(
            gained, "au moins un fait du profil laissé par les règles est lu dans sa liste"
        )
