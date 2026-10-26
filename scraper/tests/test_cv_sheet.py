"""« Mon CV » — le worker propose la Fiche d'une ligne du CV (job `cv_sheet`, migration 165).

Ce que ces tests tiennent : le modèle ne lit que les lignes du CV et ce que la personne a écrit
(jamais le PDF, jamais l'en-tête) ; chaque fait proposé garde sa source, une citation qui n'est
pas dans sa source est retirée ; un texte qui cite un nombre absent des sources est jeté (règle
de apply/figures.py, même témoin que l'app) ; le worker n'écrit que la proposition ; le
propriétaire passe par son abonnement, tout autre compte par l'API avec quota ; rien du CV dans
un journal. Aucun appel réel. Le CV est fictif.
"""

from __future__ import annotations

import json
import os
import unittest
from datetime import UTC, datetime
from pathlib import Path
from unittest import mock

import cv_sheet
import llm_worker
from apply import figures
from scoring import llm, plans, routing
from scoring.backends import Completion
from tests.fakes import OWNER, FakeDb

EXT = "client@example.com"
FIXTURES = Path(__file__).parent / "fixtures/cvprep"

REQUESTED = "2026-10-20T08:00:00+00:00"


def line(
    lid: str,
    position: int,
    kind: str,
    text: str,
    *,
    parent: str | None = None,
    user: str = "u1",
    **extra,
) -> dict:
    return {
        "id": lid,
        "user_id": user,
        "position": position,
        "kind": kind,
        "section": "Expérience" if kind in ("experience", "bullet") else "Projets",
        "parent_id": parent,
        "text": text,
        "retired_at": None,
        "sheet": {},
        "proposal": None,
        "proposal_at": None,
        "proposal_model": None,
        "requested_at": None,
        "proposal_error": None,
        "proposal_retry_at": None,
        **extra,
    }


# Ce que le modèle rend pour la puce b1 (étiquettes du prompt : L1 = l'expérience, L2 = b1).
ANSWER = {
    "story": {
        "situation": {
            "text": "Le rapport hebdomadaire se faisait à la main.",
            "sources": [{"ref": "L2", "quote": "rapport hebdomadaire"}],
        },
        "goal": {"text": "", "sources": []},
        "action": {
            "text": "J'ai écrit un script pandas.",
            "sources": [
                {"ref": "L2", "quote": "avec pandas"},
                {"ref": "L1", "quote": "phrase inventée"},
            ],
        },
        "result": {
            "text": "Le rapport prend 15 minutes au lieu de 4 h.",
            "sources": [{"ref": "L2", "quote": "4 h à 20 minutes"}],
        },
    },
    "figures": [
        {
            "value": "20 minutes",
            "what": "durée du rapport après",
            "defend": "Chronométré.",
            "sources": [{"ref": "L2", "quote": "20 minutes"}],
        },
        {"value": "30 %", "what": "gain de productivité", "defend": "", "sources": []},
    ],
    "diagram": {
        "title": "Le rapport",
        "mermaid": 'flowchart LR\n  A[Export CSV] --> B[Script pandas] --> C[Rapport]\n  click A "https://evil.example"',
        "sources": [{"ref": "L2", "quote": "pandas"}],
    },
    "questions": [
        {
            "kind": "technical",
            "question": "Pourquoi pandas ?",
            "answer": "Les données arrivaient en CSV, d'après mes notes.",
            "sources": [{"ref": "N2", "quote": "arrivaient en CSV"}],
        },
        {
            "kind": "behavioral",
            "question": "Comment as-tu convaincu ton équipe ?",
            "answer": "J'ai gagné 3 heures par semaine.",
            "sources": [],
        },
        {
            "kind": "technical",
            "question": "Pourquoi pas 50 % plus vite ?",
            "answer": "",
            "sources": [],
        },
    ],
    "pitfalls": [
        {
            "avoid": "automatisé tout le reporting",
            "say": "automatisé un rapport",
            "why": "Un seul rapport.",
        }
    ],
    "dont_claim": [
        {"text": "J'ai dirigé le projet.", "why": "Rien ne le dit."},
        {"text": "Gain de 40 %.", "why": ""},
    ],
}


class FakeModel(llm.LLMClient):
    def __init__(self, answer: object = ANSWER, *, billed: bool, fail: Exception | None = None):
        super().__init__(model="claude-haiku-5-5")
        self.billed, self.name = billed, ("sdk" if billed else "claude-cli")
        self.answer, self.fail = answer, fail
        self.seen: list[tuple[str, str]] = []

    def _call(self, system: str, user: str, max_out: int, schema: dict | None) -> Completion:
        self.seen.append((system, user))
        if self.fail:
            raise self.fail
        text = self.answer if isinstance(self.answer, str) else json.dumps(self.answer)
        return Completion(text=text, input_tokens=6000, output_tokens=1500, cost_usd=0.0015)


class WitnessTests(unittest.TestCase):
    """Mêmes cas que l'app (cv-numbers.test.mts) : la règle du worker et celle de l'écran."""

    def test_numbers(self) -> None:
        for case in json.loads((FIXTURES / "numbers.json").read_text(encoding="utf-8"))["cases"]:
            self.assertEqual(
                figures.added(case["text"], *case["known"]), case["added"], case["text"]
            )

    def test_quotes(self) -> None:
        for case in json.loads((FIXTURES / "quotes.json").read_text(encoding="utf-8"))["cases"]:
            self.assertEqual(
                cv_sheet.quote_in(case["source"], case["quote"]), case["found"], case["quote"]
            )

    def test_person_text_is_the_same_source_as_on_screen(self) -> None:
        sheet = {
            "notes": "Deux camarades.",
            "story": {"result": "Rapport en 20 minutes."},
            "figures": [
                {
                    "id": "f1",
                    "value": "12",
                    "what": "responsables",
                    "defend": "La liste de diffusion.",
                }
            ],
        }
        self.assertEqual(
            cv_sheet.person_text(sheet),
            "Deux camarades.\nRapport en 20 minutes.\n12 — responsables — La liste de diffusion.",
        )


def cv() -> list[dict]:
    return [
        line("e1", 0, "experience", "Atelier Rhône — Analyste de données (stage) · 2025"),
        line(
            "b1",
            1,
            "bullet",
            "Automatisé le rapport hebdomadaire avec pandas, de 4 h à 20 minutes",
            parent="e1",
            sheet={"notes": "Les données arrivaient en CSV."},
        ),
        line("b2", 2, "bullet", "Présenté les résultats à 12 responsables", parent="e1"),
        line(
            "p1",
            3,
            "project",
            "Carnet — simulateur de carnet d'ordres",
            sheet={"notes": "Projet perso, numéro de téléphone 06 00 00 00 00."},
        ),
    ]


class PromptAndGroundingTests(unittest.TestCase):
    def test_the_prompt_reads_the_cv_lines_and_only_the_notes_around_the_line(self) -> None:
        lines = cv()
        prompt, labels = cv_sheet.user_prompt(lines, "b1")
        self.assertIn("L1 [expérience] Atelier Rhône — Analyste de données (stage) · 2025", prompt)
        self.assertIn("L2 [puce de L1] Automatisé le rapport", prompt)
        self.assertIn(
            "N2 (ce que la personne a écrit pour L2) : Les données arrivaient en CSV.", prompt
        )
        self.assertIn("La ligne à préparer : L2.", prompt)
        # Les notes d'une ligne éloignée ne partent pas au modèle.
        self.assertNotIn("téléphone", prompt)
        self.assertEqual(labels["L2"], ("b1", lines[1]["text"]))
        self.assertEqual(labels["N2"][0], "notes:b1")

    def test_a_retired_line_is_not_read(self) -> None:
        lines = cv()
        lines[3]["retired_at"] = "2026-10-19T00:00:00+00:00"
        prompt, _ = cv_sheet.user_prompt(lines, "b1")
        self.assertNotIn("Carnet", prompt)

    def test_grounding_keeps_sourced_facts_and_drops_invented_numbers(self) -> None:
        lines = cv()
        _, labels = cv_sheet.user_prompt(lines, "b1")
        proposal, rejected = cv_sheet.ground(ANSWER, lines, "b1", labels)
        story = proposal["story"]
        self.assertEqual(
            story["situation"]["sources"], [{"ref": "b1", "quote": "rapport hebdomadaire"}]
        )
        # La citation inventée est retirée, la vraie reste.
        self.assertEqual(story["action"]["sources"], [{"ref": "b1", "quote": "avec pandas"}])
        # « 15 minutes » n'est dans aucune source : la partie est jetée ; une partie vide n'existe pas.
        self.assertNotIn("result", story)
        self.assertNotIn("goal", story)
        self.assertEqual([f["value"] for f in proposal["figures"]], ["20 minutes"])
        # Le diagramme garde ses nœuds, sans l'instruction « click » (lien sortant).
        self.assertEqual(
            proposal["diagram"]["mermaid"],
            "flowchart LR\n  A[Export CSV] --> B[Script pandas] --> C[Rapport]",
        )
        # Une réponse au chiffre inventé perd sa réponse ; une question au chiffre inventé est jetée.
        self.assertEqual(
            [(q["question"], q["answer"]) for q in proposal["questions"]],
            [
                ("Pourquoi pandas ?", "Les données arrivaient en CSV, d'après mes notes."),
                ("Comment as-tu convaincu ton équipe ?", ""),
            ],
        )
        self.assertEqual(
            proposal["questions"][0]["sources"], [{"ref": "notes:b1", "quote": "arrivaient en CSV"}]
        )
        self.assertEqual([d["text"] for d in proposal["dontClaim"]], ["J'ai dirigé le projet."])
        self.assertEqual(len(proposal["pitfalls"]), 1)
        self.assertGreaterEqual(rejected, 5)

    def test_a_diagram_that_is_not_mermaid_is_dropped(self) -> None:
        lines = cv()
        _, labels = cv_sheet.user_prompt(lines, "b1")
        answer = {
            **ANSWER,
            "diagram": {"title": "x", "mermaid": "<script>alert(1)</script>", "sources": []},
        }
        proposal, _ = cv_sheet.ground(answer, lines, "b1", labels)
        self.assertIsNone(proposal["diagram"])

    def test_a_link_that_no_source_gives_is_dropped(self) -> None:
        lines = cv()
        _, labels = cv_sheet.user_prompt(lines, "b1")
        answer = {
            "story": {
                "action": {
                    "text": "Code sur github.com/someone/rapport.",
                    "sources": [{"ref": "L2", "quote": "pandas"}],
                }
            }
        }
        proposal, _ = cv_sheet.ground(answer, lines, "b1", labels)
        self.assertNotIn("action", proposal["story"])


class CvSheetJobTests(unittest.TestCase):
    def setUp(self) -> None:
        self.patches = [
            mock.patch.dict(os.environ, {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "50"})
        ]
        for p in self.patches:
            p.start()
        os.environ.pop(plans.CV_PUBLIC_ENV, None)
        self.store = {
            "kairo_users": [{"id": "u1", "email": EXT}, {"id": "u0", "email": OWNER}],
            "subscription": [{"user_id": "u1", "plan": plans.PRO, "status": "active"}],
            "llm_quota": [],
            "llm_usage": [],
            "llm_job": [],
            "cv_line": cv()
            + [
                line(
                    "other",
                    0,
                    "project",
                    "Ligne d'un autre compte",
                    user="u9",
                    requested_at=REQUESTED,
                )
            ],
        }
        self.db = FakeDb(self.store)
        self.logs: list[str] = []

    def tearDown(self) -> None:
        for p in reversed(self.patches):
            p.stop()

    def _request(self, *ids: str, at: str = REQUESTED) -> None:
        for row in self.store["cv_line"]:
            if row["id"] in ids:
                row["requested_at"] = at

    def _job(self, user: str = "u1", backend: str = routing.SDK) -> dict:
        job = {
            "id": f"job-{len(self.store['llm_job'])}",
            "user_id": user,
            "kind": "cv_sheet",
            "payload": {},
            "backend": backend,
            "status": "queued",
            "attempts": 0,
            "created_at": datetime.now(UTC).isoformat(),
        }
        self.store["llm_job"].append(job)
        return job

    def _run(self, job: dict, model: FakeModel, *, max_lines: int | None = None) -> str:
        email = OWNER if job["user_id"] == "u0" else EXT
        wanted = routing.SDK if model.billed else routing.CLI
        with mock.patch.object(
            routing, "resolve_for_user", return_value=routing.Route(email, wanted, model, [])
        ):
            if max_lines is None:
                return llm_worker.run_job(self.db, job, wanted, log=self.logs.append)
            return llm_worker.run_cv_sheet_job(
                self.db, job, wanted, log=self.logs.append, max_lines=max_lines
            )

    def _line(self, lid: str) -> dict:
        return next(r for r in self.store["cv_line"] if r["id"] == lid)

    def test_the_proposal_is_written_to_the_line_and_nothing_else(self) -> None:
        self._request("b1")
        model = FakeModel(billed=True)
        self.assertEqual(self._run(self._job(), model), "done")
        b1 = self._line("b1")
        self.assertEqual(
            b1["proposal"]["story"]["situation"]["text"],
            "Le rapport hebdomadaire se faisait à la main.",
        )
        self.assertIsNone(b1["requested_at"])
        self.assertIsNotNone(b1["proposal_at"])
        self.assertEqual(b1["proposal_model"], "claude-haiku-5-5")
        # La fiche de la personne et le texte de la ligne ne bougent pas.
        self.assertEqual(b1["sheet"], {"notes": "Les données arrivaient en CSV."})
        self.assertIsNone(self._line("b2")["proposal"])
        # La ligne d'un autre compte n'est ni lue ni écrite.
        self.assertIsNone(self._line("other")["proposal"])
        self.assertNotIn("Ligne d'un autre compte", model.seen[0][1])
        # Un appel facturé est compté : une fiche = un élément du quota.
        self.assertEqual(
            [(u["kind"], u["items"]) for u in self.store["llm_usage"]], [("cv_sheet", 1)]
        )
        self.assertEqual(self.store["llm_job"][0]["status"], "done")

    def test_the_owner_goes_through_his_subscription_without_usage(self) -> None:
        for row in self.store["cv_line"]:
            row["user_id"] = "u0" if row["user_id"] == "u1" else row["user_id"]
        self._request("b1", "b2")
        self.assertEqual(self._run(self._job("u0", routing.CLI), FakeModel(billed=False)), "done")
        self.assertIsNotNone(self._line("b2")["proposal"])
        self.assertEqual(self.store["llm_usage"], [])

    def test_a_quota_reached_is_told_on_each_waiting_line(self) -> None:
        self._request("b1", "b2")
        today = (
            datetime.now(UTC).replace(day=1, hour=0, minute=0, second=1, microsecond=0).isoformat()
        )
        limit = plans.LIMITS[plans.PRO]["cv_sheets_per_month"]
        self.store["llm_usage"] += [
            {
                "user_id": "u1",
                "kind": "cv_sheet",
                "items": 1,
                "cost_usd": 0.0001,
                "created_at": today,
            }
        ] * limit
        model = FakeModel(billed=True)
        self._run(self._job(), model)
        self.assertEqual(model.seen, [])
        for lid in ("b1", "b2"):
            row = self._line(lid)
            self.assertEqual((row["proposal_error"], row["requested_at"]), ("quota", None))
            self.assertIsNotNone(row["proposal_retry_at"])

    def test_no_subscription_is_told_as_paywall_not_as_a_quota(self) -> None:
        self._request("b1", "b2")
        self.store["subscription"] = []
        model = FakeModel(billed=True)
        self._run(self._job(), model)
        self.assertEqual(model.seen, [])
        for lid in ("b1", "b2"):
            row = self._line(lid)
            self.assertEqual(
                (row["proposal_error"], row["requested_at"], row["proposal_retry_at"]),
                ("paywall", None, None),
            )

    def test_a_base_without_190_falls_back_to_closed(self) -> None:
        self._request("b1")
        self.store["subscription"] = []
        table = self.db.table

        def strict(name):
            builder = table(name)
            if name != "cv_line":
                return builder
            update = builder.update

            def refuse_paywall(values):
                if values.get("proposal_error") == "paywall":
                    raise RuntimeError('violates check constraint "cv_line_proposal_error_check"')
                return update(values)

            builder.update = refuse_paywall
            return builder

        with mock.patch.object(self.db, "table", side_effect=strict):
            self._run(self._job(), FakeModel(billed=True))
        self.assertEqual(self._line("b1")["proposal_error"], "closed")

    def test_public_accounts_can_be_switched_off(self) -> None:
        self._request("b1")
        with mock.patch.dict(os.environ, {plans.CV_PUBLIC_ENV: "0"}):
            self._run(self._job(), FakeModel(billed=True))
        self.assertEqual(self._line("b1")["proposal_error"], "closed")

    def test_a_model_failure_is_told_on_its_line_and_never_logs_the_cv(self) -> None:
        self._request("b1", "b2")
        self._run(self._job(), FakeModel(billed=True, fail=RuntimeError("Atelier Rhône a planté")))
        self.assertEqual(self._line("b1")["proposal_error"], "error")
        self.assertEqual(self._line("b2")["proposal_error"], "error")
        journal = "\n".join(self.logs)
        self.assertNotIn("Atelier", journal)
        self.assertNotIn("pandas", journal)
        self.assertNotIn("Atelier", json.dumps(self.store["llm_job"]))

    def test_an_unreadable_answer_is_an_error_not_a_proposal(self) -> None:
        self._request("b1")
        self._run(self._job(), FakeModel("Je ne peux pas.", billed=True))
        self.assertEqual(self._line("b1")["proposal_error"], "error")
        self.assertIsNone(self._line("b1")["proposal"])

    def test_the_fast_lane_takes_one_line_and_leaves_the_job_queued(self) -> None:
        self._request("b1", "b2")
        job = self._job()
        self.assertEqual(self._run(job, FakeModel(billed=True), max_lines=1), "queued")
        self.assertEqual(self.store["llm_job"][0]["status"], "queued")
        self.assertEqual(
            sum(1 for r in self.store["cv_line"] if r["user_id"] == "u1" and r["proposal"]), 1
        )
        self.assertEqual(self._run(job, FakeModel(billed=True), max_lines=1), "done")
        self.assertIsNotNone(self._line("b2")["proposal"])

    def test_a_line_asked_again_during_its_reading_stays_asked(self) -> None:
        self._request("b1")
        model = FakeModel(billed=True)
        real = model._call

        def again(system: str, user: str, max_out: int, schema: dict | None) -> Completion:
            self._request(
                "b1", at="2026-10-20T08:05:00+00:00"
            )  # la personne redemande pendant l'appel
            return real(system, user, max_out, schema)

        model._call = again  # type: ignore[method-assign]
        self._run(self._job(), model, max_lines=1)
        b1 = self._line("b1")
        self.assertIsNotNone(b1["proposal"])
        self.assertEqual(b1["requested_at"], "2026-10-20T08:05:00+00:00")

    def test_a_job_routed_to_the_wrong_worker_fails_and_says_it_on_the_lines(self) -> None:
        self._request("b1")
        job = self._job("u1", routing.CLI)  # un compte public ne passe jamais par l'abonnement
        status = llm_worker.run_job(self.db, job, routing.CLI, log=self.logs.append)
        self.assertEqual(status, "failed")
        self.assertEqual(self._line("b1")["proposal_error"], "error")

    def test_a_line_asked_again_during_a_failed_call_stays_asked(self) -> None:
        """Le premier appel échoue pendant que la personne redemande : sa demande reste, et la
        ligne repasse aussitôt (sans la garde, l'échec effacerait la nouvelle demande)."""
        self._request("b1")
        model = FakeModel(billed=True)
        real = model._call
        calls: list[int] = []

        def flaky(system: str, user: str, max_out: int, schema: dict | None) -> Completion:
            calls.append(1)
            if len(calls) == 1:
                self._request("b1", at="2026-10-20T08:05:00+00:00")
                raise RuntimeError("panne")
            return real(system, user, max_out, schema)

        model._call = flaky  # type: ignore[method-assign]
        self._run(self._job(), model, max_lines=1)
        b1 = self._line("b1")
        self.assertEqual(len(calls), 2)
        self.assertIsNotNone(b1["proposal"])
        self.assertEqual((b1["requested_at"], b1["proposal_error"]), (None, None))


class PlanTests(unittest.TestCase):
    def test_a_sheet_has_its_own_monthly_quota(self) -> None:
        self.assertEqual(plans.QUOTA_BY_KIND["cv_sheet"], ("cv_sheets_per_month", "month"))
        self.assertGreater(plans.LIMITS[plans.PRO]["cv_sheets_per_month"], 0)


if __name__ == "__main__":
    unittest.main()


class ProfileSourceTests(unittest.TestCase):
    """Le profil candidat est une source : ses faits de parcours seulement, cités comme le CV."""

    PROFILE = {
        "identity": {"first_name": "Camille", "phone": "+33 6 00 00 00 00"},
        "links": {"github": "https://github.com/cmartin-dev"},
        "education": {"school": "Université du Léman", "start": "2024-09"},
        "skills": {"programming_languages": ["Python", "C++"]},
    }

    def test_only_career_facts_of_the_profile_reach_the_model(self) -> None:
        text = cv_sheet.profile_text(self.PROFILE)
        self.assertIn("education.start : 2024-09", text)
        self.assertIn("skills.programming_languages[1] : C++", text)
        self.assertNotIn("Camille", text)
        self.assertNotIn("github", text)
        prompt, labels = cv_sheet.user_prompt(cv(), "e1", text)
        self.assertIn("P (le profil candidat que la personne a rempli dans Kairo) :", prompt)
        self.assertEqual(labels["P"][0], "profile")

    def test_a_number_from_the_profile_stands_only_when_it_is_cited(self) -> None:
        lines = cv()
        _, labels = cv_sheet.user_prompt(lines, "e1", cv_sheet.profile_text(self.PROFILE))
        cited = {
            "story": {
                "result": {
                    "text": "Entrée en 2024.",
                    "sources": [{"ref": "P", "quote": "start : 2024-09"}],
                }
            }
        }
        proposal, _ = cv_sheet.ground(cited, lines, "e1", labels)
        self.assertEqual(
            proposal["story"]["result"]["sources"], [{"ref": "profile", "quote": "start : 2024-09"}]
        )
        uncited = {"story": {"result": {"text": "Entrée en 2024.", "sources": []}}}
        proposal, _ = cv_sheet.ground(uncited, lines, "e1", labels)
        self.assertNotIn("result", proposal["story"])

    def test_the_billed_worker_reads_the_account_profile_from_the_database(self) -> None:
        store = {
            "kairo_users": [{"id": "u1", "email": EXT}],
            "subscription": [{"user_id": "u1", "plan": plans.PRO, "status": "active"}],
            "llm_quota": [],
            "llm_usage": [],
            "llm_job": [
                {
                    "id": "job-0",
                    "user_id": "u1",
                    "kind": "cv_sheet",
                    "payload": {},
                    "backend": routing.SDK,
                    "status": "queued",
                    "attempts": 0,
                }
            ],
            "cv_line": [line("e1", 0, "experience", "Atelier Rhône", requested_at=REQUESTED)],
            "apply_profile": [{"user_id": "u1", "data": self.PROFILE, "answers": []}],
        }
        model = FakeModel(billed=True)
        route = routing.Route(EXT, routing.SDK, model, [])
        with (
            mock.patch.dict(os.environ, {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "50"}),
            mock.patch.object(routing, "resolve_for_user", return_value=route),
        ):
            llm_worker.run_job(FakeDb(store), store["llm_job"][0], routing.SDK, log=lambda _m: None)
        self.assertIn("education.start : 2024-09", model.seen[0][1])
        self.assertNotIn("+33", model.seen[0][1])


class ReviewFixTests(unittest.TestCase):
    """Défauts relevés par la revue du 20/10."""

    def test_a_contact_written_in_a_line_never_reaches_the_model(self) -> None:
        lines = cv()
        lines[3]["text"] = (
            "Carnet — simulateur · écrire à camille.martin@example.org ou au +33 6 12 34 56 78"
        )
        prompt, _ = cv_sheet.user_prompt(lines, "p1")
        self.assertNotIn("example.org", prompt)
        self.assertNotIn("12 34", prompt)
        self.assertIn("[coordonnée retirée]", prompt)

    def test_grades_of_the_profile_never_reach_the_model(self) -> None:
        text = cv_sheet.profile_text(
            {
                "education": {
                    "school": "Université du Léman",
                    "gpa": "5.4",
                    "gpa_best": "5.6",
                    "gpa_tables": {"uk": "First"},
                    "grades": [5.5],
                }
            }
        )
        self.assertIn("Université du Léman", text)
        for word in ("gpa", "5.4", "First", "grades"):
            self.assertNotIn(word, text)

    def test_a_number_from_the_profile_must_be_inside_the_quote(self) -> None:
        lines = cv()
        profile = cv_sheet.profile_text(
            {
                "education": {"school": "Université du Léman", "start": "2024"},
                "employment": [{"company": "Atelier Rhône", "team_size": "7"}],
            }
        )
        _, labels = cv_sheet.user_prompt(lines, "e1", profile)
        answer = {
            "story": {
                "situation": {
                    "text": "Une équipe de 7 en 2024.",
                    "sources": [{"ref": "P", "quote": "education.start : 2024"}],
                }
            }
        }
        proposal, _ = cv_sheet.ground(answer, lines, "e1", labels)
        self.assertNotIn("situation", proposal["story"])  # « 7 » n'est pas dans la citation
