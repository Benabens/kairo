"""Échéances — le bilan collé, lu par le worker (migration 161, job `agenda_extract`).

Ce que ces tests tiennent : le modèle ne fait que citer (le prompt le dit, l'app vérifie) ; le
propriétaire passe par son abonnement, tout autre compte par l'API, quota et plafonds vérifiés
AVANT l'appel ; un bilan que personne n'attend plus n'est pas lu ; le bilan n'apparaît dans
aucun journal ; la voie rapide de la Capture sert aussi ces jobs. Aucun appel réel. Les bilans
sont fictifs.
"""

from __future__ import annotations

import json
import os
import unittest
from datetime import UTC, datetime, timedelta
from unittest import mock

import agenda_extract
import llm_worker
from scoring import llm, plans, routing
from scoring.backends import Completion
from tests.fakes import OWNER, FakeDb

EXT = "client@example.com"
TEXT = "Mardi 20/10 :\n- 13h00–13h30 entretien Teams Nordlys\nRefus : Fjord Trading"
ANSWER = {
    "items": [
        {
            "status": "a_venir",
            "kind": "interview",
            "title": "entretien Teams",
            "company": "Nordlys",
            "quote": "13h00–13h30 entretien Teams Nordlys",
            "date": "Mardi 20/10",
            "time": "13h00–13h30",
            "duration": None,
            "plan": None,
            "advice": None,
            "platform": "Teams",
            "language": None,
            "link": None,
        }
    ]
}


class FakeModel(llm.LLMClient):
    """Un modèle scripté : compte ses appels comme un vrai client, sans réseau."""

    def __init__(self, answer: object = ANSWER, *, billed: bool, fail: Exception | None = None):
        super().__init__(model="claude-haiku-5-5")
        self.billed, self.name = billed, ("sdk" if billed else "claude-cli")
        self.answer, self.fail = answer, fail
        self.seen: list[tuple[str, str, int]] = []

    def _call(self, system: str, user: str, max_out: int, schema: dict | None) -> Completion:
        self.seen.append((system, user, max_out))
        if self.fail:
            raise self.fail
        text = self.answer if isinstance(self.answer, str) else json.dumps(self.answer)
        return Completion(text=text, input_tokens=2400, output_tokens=600, cost_usd=0.0009)


class PromptTests(unittest.TestCase):
    def test_le_modele_cite_et_ne_calcule_aucune_date(self) -> None:
        prompt = agenda_extract.system_prompt()
        self.assertIn("extrait EXACT du bilan, copié mot pour mot", prompt)
        self.assertIn("Tu ne calcules AUCUNE date", prompt)
        # Aucune date du jour dans le prompt : rien ne l'invite à en résoudre une.
        self.assertNotRegex(prompt, r"Nous sommes le|\d{4}-\d{2}-\d{2}")

    def test_une_reponse_en_bloc_markdown_est_lue_une_reponse_sans_liste_ne_lest_pas(self) -> None:
        fenced = "```json\n" + json.dumps(ANSWER) + "\n```"
        self.assertEqual(agenda_extract.parse_answer(fenced), ANSWER)
        for bad in ('{"elements": []}', "rien à lire", '{"items": "x"}', '{"items": [1,'):
            with self.assertRaises(ValueError):
                agenda_extract.parse_answer(bad)


class AgendaJobTests(unittest.TestCase):
    def setUp(self) -> None:
        env = {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "50"}
        self.patch = mock.patch.dict(os.environ, env)
        self.patch.start()
        os.environ.pop("KAIRO_AGENDA_PUBLIC", None)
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
        self.patch.stop()

    def _job(self, user: str = "u1", backend: str = routing.SDK, age_s: int = 3) -> dict:
        job = {
            "id": f"job-{len(self.store['llm_job'])}",
            "user_id": user,
            "kind": agenda_extract.KIND,
            "payload": {"text": TEXT},
            "backend": backend,
            "status": "queued",
            "attempts": 0,
            "result": None,
            "created_at": (datetime.now(UTC) - timedelta(seconds=age_s)).isoformat(),
        }
        self.store["llm_job"].append(job)
        return job

    def _run(self, job: dict, model: FakeModel) -> str:
        email = OWNER if job["user_id"] == "u0" else EXT
        wanted = routing.SDK if model.billed else routing.CLI
        with mock.patch.object(
            routing, "resolve_for_user", return_value=routing.Route(email, wanted, model, [])
        ):
            return llm_worker.run_job(self.db, job, wanted, log=self.logs.append)

    def _usage(self, n: int) -> None:
        start = datetime.now(UTC).replace(day=1, hour=0, minute=0, second=1, microsecond=0)
        self.store["llm_usage"] += [
            {
                "user_id": "u1",
                "kind": agenda_extract.KIND,
                "items": 1,
                "cost_usd": 0.001,
                "created_at": start.isoformat(),
            }
            for _ in range(n)
        ]

    def test_un_autre_compte_est_lu_par_le_worker_facture_et_recoit_sa_lecture(self) -> None:
        job, model = self._job(), FakeModel(billed=True)

        self.assertEqual(self._run(job, model), "done")

        [(system, user, max_out)] = model.seen
        self.assertEqual(system, agenda_extract.system_prompt())
        self.assertEqual((user, max_out), (TEXT, agenda_extract.MAX_OUTPUT_TOKENS))
        self.assertEqual(job["result"], {"reading": ANSWER, "model": "claude-haiku-5-5"})
        [usage] = self.store["llm_usage"]
        self.assertEqual((usage["user_id"], usage["kind"]), ("u1", agenda_extract.KIND))

    def test_le_quota_du_mois_est_verifie_avant_lappel(self) -> None:
        self._usage(plans.LIMITS[plans.PRO]["agenda_extractions_per_month"])
        job, model = self._job(), FakeModel(billed=True)

        self.assertEqual(self._run(job, model), "failed")

        self.assertEqual(model.seen, [])
        self.assertEqual(job["result"]["reason"], "quota")
        self.assertIn("retry_at", job["result"])

    def test_le_proprietaire_est_lu_sur_son_abonnement_rien_nest_facture(self) -> None:
        os.environ["KAIRO_SPEND_CAP_USD"] = "0"
        job, model = self._job(user="u0", backend=routing.CLI), FakeModel(billed=False)

        self.assertEqual(self._run(job, model), "done")

        self.assertEqual(job["result"]["reading"], ANSWER)
        self.assertEqual(self.store["llm_usage"], [])

    def test_linterrupteur_du_service_ferme_les_comptes_publics_seulement(self) -> None:
        os.environ["KAIRO_AGENDA_PUBLIC"] = "0"
        closed, model = self._job(), FakeModel(billed=True)
        self._run(closed, model)
        self.assertEqual((model.seen, closed["result"]), ([], {"reason": "closed"}))
        owner = self._job(user="u0", backend=routing.CLI)
        self.assertEqual(self._run(owner, FakeModel(billed=False)), "done")

    def test_un_bilan_que_personne_nattend_plus_nest_pas_lu(self) -> None:
        job = self._job(age_s=agenda_extract.STALE_AFTER_S + 5)
        model = FakeModel(billed=True)

        self.assertEqual(self._run(job, model), "failed")

        self.assertEqual(model.seen, [])
        self.assertEqual((job["result"], job["payload"]), ({"reason": "expired"}, {}))

    def test_une_reponse_sans_liste_est_un_echec_dit_a_lecran(self) -> None:
        job = self._job()
        self.assertEqual(self._run(job, FakeModel({"elements": []}, billed=True)), "failed")
        self.assertEqual(job["result"], {"reason": "error"})
        self.assertEqual(job["last_error"], "ValueError")

    def test_le_bilan_napparait_dans_aucun_journal_ni_dans_la_file(self) -> None:
        leak = RuntimeError("claude : sortie non JSON ('entretien Teams Nordlys')")
        job = self._job(user="u0", backend=routing.CLI)

        self._run(job, FakeModel(billed=False, fail=leak))

        said = " ".join([*self.logs, str(job.get("last_error") or "")]).lower()
        self.assertNotIn("nordlys", said)
        self.assertEqual(job["last_error"], "RuntimeError")


class FastLaneTests(unittest.TestCase):
    def test_la_voie_rapide_prend_les_bilans_et_les_notes_de_la_capture(self) -> None:
        now = datetime.now(UTC).isoformat()

        def job(job_id: str, kind: str, backend: str = "sdk") -> dict:
            return {
                "id": job_id,
                "kind": kind,
                "backend": backend,
                "status": "queued",
                "created_at": now,
            }

        store = {
            "llm_job": [
                job("a", "capture_extract"),
                job("b", agenda_extract.KIND),
                job("c", "rescore"),
                job("d", agenda_extract.KIND, "claude-cli"),
            ]
        }
        picked = llm_worker.pick_capture_jobs(FakeDb(store), routing.SDK)
        self.assertEqual(sorted(j["id"] for j in picked), ["a", "b"])

    def test_le_menage_vide_aussi_les_bilans_et_survit_sans_la_161(self) -> None:
        calls: list[str] = []

        class Db(FakeDb):
            def rpc(self, name, params=None):
                calls.append(name)
                if name == "agenda_job_purge":
                    raise RuntimeError("Could not find the function public.agenda_job_purge")
                return super().rpc(name, params)

        db = Db({"llm_job": []})
        db.rpcs = {"capture_job_purge": lambda params: 0}
        llm_worker.purge_captures(db, log=lambda *_: None)
        self.assertEqual(calls, ["capture_job_purge", "agenda_job_purge"])
