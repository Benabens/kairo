"""« Mon CV » adapté à une offre — le Jury (job `cv_jury`, migration 179).

Ce que ces tests tiennent, pour tous les comptes : le modèle ne lit que les Lignes du CV de
base, les notes de la personne, les faits de parcours de son profil et l'offre — jamais une
note scolaire ni une coordonnée ; une Correction ne fait que reformuler, préciser, déplacer ou
retirer une Ligne ; un nombre sans Source la fait écarter ; un terme sans Source la laisse
« à confirmer », sauf dans une ligne de compétences, où elle est écartée (jamais une compétence
ajoutée que rien ne prouve) ; les trois Juges sont dédoublonnés ; une passe du jury = 1 du quota
« fiches de Mon CV » ; le propriétaire passe par son abonnement ; rien du CV dans un journal.
Aucun appel réel. Le CV et l'offre sont fictifs.
"""

from __future__ import annotations

import json
import os
import threading
import unittest
from datetime import UTC, datetime
from pathlib import Path
from unittest import mock

import cv_jury
import llm_worker
from scoring import llm, plans, routing
from scoring.backends import Completion
from tests.fakes import OWNER, FakeDb

EXT = "client@example.com"
FIXTURES = Path(__file__).parent / "fixtures/cvjury"


def line(lid, position, kind, section, text, *, parent=None):
    return {
        "id": lid,
        "position": position,
        "kind": kind,
        "section": section,
        "parent_id": parent,
        "text": text,
    }


def base() -> list[dict]:
    """Le CV de base copié au moment du jury (sans l'en-tête)."""
    return [
        line("ed", 0, "education", "Education", "Université du Léman · Expected Graduation: 2028"),
        line(
            "ed1",
            1,
            "bullet",
            "Education",
            "Coursework: Algorithms (5.5/6), Machine Learning (5.75/6), Databases",
            parent="ed",
        ),
        line("xp", 2, "experience", "Experience", "Atelier Rhône, Data Analyst Intern · 2025"),
        line(
            "xp1",
            3,
            "bullet",
            "Experience",
            "Automated the weekly report with pandas, from 4 h to 20 minutes",
            parent="xp",
        ),
        line("xp2", 4, "bullet", "Experience", "Presented results to 12 managers", parent="xp"),
        line("pr", 5, "project", "Projects", "Carnet — order-book simulator in C++"),
        line(
            "pr1", 6, "bullet", "Projects", "Matching engine with price-time priority", parent="pr"
        ),
        line("sk", 7, "skills", "Skills", "Languages: Python, SQL"),
        line(
            "ac",
            8,
            "activity",
            "Activities",
            "Chess club treasurer, contact: tresor@echecs.example",
        ),
    ]


SHEETS = {"xp1": {"notes": "The data came as CSV exports; my GPA was 5.1/6."}}
PROFILE = "employment[0].title : Data Analyst Intern\nskills.tools[0] : Docker"
OFFER = {
    "title": "Technology Developer Intern",
    "company": "Nordlys Bank",
    "location": "London",
    "description": "You will build services in Java and C++ with Kubernetes. Agile team.",
}


def sources(request: str = "") -> cv_jury.Sources:
    return cv_jury.Sources.of(base(), SHEETS, PROFILE, OFFER, request=request)


def objection(line_label, action, *, severity="important", reason="Une raison.", **correction):
    return {
        "line": line_label,
        "severity": severity,
        "reason": reason,
        "correction": {"action": action, **correction} if action else None,
    }


class GradeTests(unittest.TestCase):
    """Revue du 21/10 : des notes partaient au modèle hors d'une formation."""

    def test_grades_are_masked_wherever_they_are(self) -> None:
        lines = [
            line("cw", 0, "activity", "Coursework", "Analysis (6/6), Probability (18/20), Signals"),
            line(
                "ed",
                1,
                "education",
                "Education",
                "Université du Léman, Average 5.6, Top 5%, Mention très bien",
            ),
            line(
                "hn", 2, "activity", "Awards", "First Class Honours; summa cum laude; Dean's List"
            ),
            line(
                "ok", 3, "project", "Projects", "Verilog library (42/42 testbenches), 24/7 service"
            ),
        ]
        sheets = {"ok": {"notes": "J'avais 5.75 de moyenne ce semestre-là, GPA 3.9."}}
        prompt = cv_jury.user_prompt(cv_jury.Sources.of(lines, sheets, "", OFFER))
        for grade in (
            "6/6",
            "18/20",
            "5.6",
            "5%",
            "très bien",
            "First Class",
            "cum laude",
            "Dean",
            "5.75",
            "3.9",
        ):
            self.assertNotIn(grade, prompt, grade)
        self.assertIn("42/42 testbenches), 24/7 service", prompt)


class PromptTests(unittest.TestCase):
    def test_the_judges_read_lines_notes_profile_and_offer_never_grades_nor_contacts(self) -> None:
        src = sources()
        prompt = cv_jury.user_prompt(src)
        self.assertIn("L4 [puce de L3] Automated the weekly report with pandas", prompt)
        self.assertIn("L8 [compétences, rubrique Skills] Languages: Python, SQL", prompt)
        self.assertIn("N4 (ce que la personne a écrit pour L4) : The data came as CSV", prompt)
        self.assertIn("P (le profil candidat", prompt)
        self.assertIn("Technology Developer Intern", prompt)
        self.assertIn("Kubernetes", prompt)
        # Une note scolaire ne part jamais au modèle : remplacée par une marque à recopier.
        self.assertNotIn("5.5/6", prompt)
        self.assertNotIn("5.75/6", prompt)
        self.assertNotIn("5.1/6", prompt)
        self.assertIn("Algorithms (⟦G1⟧), Machine Learning (⟦G2⟧)", prompt)
        # Une coordonnée écrite dans une ligne non plus.
        self.assertNotIn("tresor@echecs.example", prompt)

    def test_each_judge_has_its_own_reading(self) -> None:
        prompts = {judge: cv_jury.system_prompt(judge) for judge in cv_jury.JUDGES}
        self.assertEqual(len(set(prompts.values())), 3)
        self.assertIn("ATS", prompts["ats"])
        self.assertIn("dix secondes", prompts["recruiter"])
        self.assertIn("entretien", prompts["manager"])
        for text in prompts.values():
            self.assertIn("Ne propose jamais d'ajouter une compétence", text)


class GroundingTests(unittest.TestCase):
    def ground(self, *items, judge="ats", request=""):
        return cv_jury.ground({"objections": list(items)}, judge, sources(request))

    def test_a_rewrite_that_only_rephrases_is_kept(self) -> None:
        kept, rejected = self.ground(
            objection(
                "L4",
                "rewrite",
                text="Automated the weekly pandas report, from 4 h to 20 minutes",
            )
        )
        self.assertEqual(rejected, 0)
        self.assertEqual(kept[0]["line"], "xp1")
        self.assertEqual(kept[0]["judges"], ["ats"])
        self.assertEqual(kept[0]["correction"]["action"], "rewrite")
        self.assertEqual(kept[0]["correction"]["unsourced"], [])

    def test_a_number_without_source_drops_the_correction(self) -> None:
        kept, rejected = self.ground(
            objection(
                "L5", "rewrite", text="Presented results to 12 managers, 30% faster decisions"
            )
        )
        self.assertEqual(rejected, 1)
        # L'Objection reste (elle dit quelque chose de vrai sur l'offre), sans Correction.
        self.assertIsNone(kept[0]["correction"])
        self.assertEqual(kept[0]["dropped"], {"why": "number", "terms": ["30%"]})

    def test_a_skill_that_nothing_proves_is_never_added(self) -> None:
        kept, _ = self.ground(objection("L8", "clarify", text="Languages: Python, SQL, Java"))
        self.assertIsNone(kept[0]["correction"])
        self.assertEqual(kept[0]["dropped"], {"why": "skill", "terms": ["Java"]})

    def test_a_skill_proven_elsewhere_in_the_cv_can_be_listed(self) -> None:
        kept, _ = self.ground(
            objection("L8", "clarify", text="Languages: Python, SQL, C++ · Libraries: pandas")
        )
        corr = kept[0]["correction"]
        self.assertEqual(corr["text"], "Languages: Python, SQL, C++ · Libraries: pandas")
        self.assertEqual(corr["unsourced"], [])
        # D'où vient chaque terme ajouté : dit par le code, jamais par le modèle.
        self.assertEqual(corr["from"], {"C++": "pr", "pandas": "xp1"})

    def test_a_term_without_source_elsewhere_is_to_confirm(self) -> None:
        kept, _ = self.ground(
            objection("L7", "rewrite", text="Matching engine with price-time priority, Kubernetes")
        )
        self.assertEqual(kept[0]["correction"]["unsourced"], ["Kubernetes"])

    def test_the_profile_and_the_notes_are_sources(self) -> None:
        kept, _ = self.ground(
            objection(
                "L4",
                "clarify",
                text="Automated the weekly report from CSV exports with pandas, Docker, from 4 h to 20 minutes",
            )
        )
        corr = kept[0]["correction"]
        self.assertEqual(corr["unsourced"], [])
        self.assertEqual(
            corr["from"], {"CSV": "notes:xp1", "exports": "notes:xp1", "Docker": "profile"}
        )

    def test_the_request_is_a_source(self) -> None:
        kept, _ = self.ground(
            objection("L1", "clarify", text="Université du Léman · Expected Graduation: Jan 2028"),
            request="mets Jan 2028",
        )
        self.assertEqual(kept[0]["correction"]["unsourced"], [])
        self.assertEqual(kept[0]["correction"]["from"], {"Jan": "request"})
        kept, _ = self.ground(
            objection("L1", "clarify", text="Université du Léman · Expected Graduation: Jan 2028")
        )
        self.assertEqual(kept[0]["correction"]["unsourced"], ["Jan"])

    def test_a_grade_is_copied_back_never_rewritten(self) -> None:
        kept, _ = self.ground(
            objection(
                "L2",
                "rewrite",
                text="Coursework: Machine Learning (⟦G2⟧), Algorithms (⟦G1⟧), Databases",
            )
        )
        self.assertEqual(
            kept[0]["correction"]["text"],
            "Coursework: Machine Learning (5.75/6), Algorithms (5.5/6), Databases",
        )
        kept, rejected = self.ground(
            objection(
                "L2", "rewrite", text="Coursework: Machine Learning, Algorithms (⟦G1⟧), Databases"
            )
        )
        self.assertEqual(rejected, 1)
        self.assertEqual(kept[0]["dropped"]["why"], "grade")

    def test_a_link_no_source_gives_is_dropped(self) -> None:
        kept, rejected = self.ground(
            objection(
                "L6", "rewrite", text="Carnet — order-book simulator in C++ (github.com/x/carnet)"
            )
        )
        self.assertEqual((rejected, kept[0]["dropped"]["why"]), (1, "link"))

    def test_moving_a_line_stays_among_its_siblings(self) -> None:
        kept, rejected = self.ground(
            objection("L5", "move", before="L4"),
            objection("L5", "move", before="L7"),  # sous une autre entrée : écartée
            objection("L7", "move", before="L3"),  # une puce parmi les entrées : écartée
        )
        self.assertEqual(rejected, 2)
        self.assertEqual(
            kept[0]["correction"],
            {"action": "move", "before": "xp1", "after": None, "scope": "line"},
        )
        self.assertEqual([k["dropped"]["why"] for k in kept[1:]], ["move", "move"])

    def test_an_entry_can_move_within_its_section_and_a_section_before_another(self) -> None:
        kept, rejected = self.ground(
            objection("L6", "move", before="L1"),  # tout « Projects » avant « Education »
            objection("L6", "move", after="L5"),  # une entrée parmi les puces d'une autre : non
        )
        self.assertEqual(rejected, 1)
        self.assertEqual(
            kept[0]["correction"],
            {"action": "move", "before": "ed", "after": None, "scope": "section"},
        )
        self.assertEqual(kept[1]["dropped"]["why"], "move")

    def test_removing_a_line_is_always_honest(self) -> None:
        kept, rejected = self.ground(objection("L9", "remove", severity="minor"))
        self.assertEqual(rejected, 0)
        self.assertEqual(kept[0]["correction"], {"action": "remove"})
        # La raison du Juge ne garde aucune coordonnée.
        kept, _ = self.ground(
            objection(
                "L9", "remove", reason="Le contact tresor@echecs.example n'a rien à faire là."
            )
        )
        self.assertNotIn("tresor@", kept[0]["reasons"][0]["reason"])

    def test_what_is_not_a_correction_is_dropped(self) -> None:
        kept, rejected = self.ground(
            objection("L99", "remove"),  # ligne inconnue
            objection("L4", "add", text="Built a RAG pipeline"),  # ajouter : pas une Correction
            objection("L4", "rewrite", text=""),
            objection(
                "L4",
                "rewrite",
                text="Automated the weekly report with pandas, from 4 h to 20 minutes",
            ),  # inchangée
            {"line": "L4", "severity": "blocking", "reason": "", "correction": None},
        )
        self.assertEqual((kept, rejected), ([], 5))

    def test_an_objection_about_the_grade_marks_is_dropped(self) -> None:
        # Essai réel du 21/10 : le Recruteur a pris les marques ⟦G1⟧ pour un CV inachevé.
        kept, rejected = self.ground(
            objection(
                None,
                None,
                severity="blocking",
                reason="Les marqueurs ⟦G1⟧ et ⟦G2⟧ font croire à un CV inachevé.",
            ),
            objection("L2", "remove", reason="Les notes (⟦G1⟧) ne servent à rien ici."),
        )
        self.assertEqual((kept, rejected), ([], 2))
        self.assertIn("n'en fais jamais une objection", cv_jury.system_prompt("recruiter"))

    def test_a_hyphenated_word_is_known_by_its_parts(self) -> None:
        kept, _ = self.ground(
            objection("L7", "rewrite", text="Matching engine with time priority and price fairness")
        )
        self.assertEqual(kept[0]["correction"]["unsourced"], ["fairness"])

    def test_a_label_is_neutral_only_as_a_label(self) -> None:
        # Revue du 21/10 : « Cloud », « DevOps », « AI » passaient comme des intitulés.
        kept, _ = self.ground(
            objection("L8", "clarify", text="Languages: Python, SQL; Tools: Git, Cloud, DevOps, AI")
        )
        self.assertEqual(
            kept[0]["dropped"], {"why": "skill", "terms": ["Git", "Cloud", "DevOps", "AI"]}
        )
        kept, _ = self.ground(objection("L8", "clarify", text="Languages: Python, SQL, go"))
        self.assertEqual(kept[0]["dropped"]["terms"], ["go"])
        kept, _ = self.ground(
            objection(
                "L7",
                "rewrite",
                text="Matching engine with price-time priority on cloud ML with DevOps",
            )
        )
        self.assertEqual(kept[0]["correction"]["unsourced"], ["cloud", "ML", "DevOps"])

    def test_an_objection_on_the_whole_cv_has_no_correction(self) -> None:
        kept, rejected = self.ground(
            objection(
                None,
                None,
                severity="blocking",
                reason="L'offre demande Kubernetes ; rien dans le CV.",
            )
        )
        self.assertEqual(rejected, 0)
        self.assertEqual((kept[0]["line"], kept[0]["correction"]), (None, None))
        self.assertEqual(kept[0]["severity"], "blocking")


class MergeTests(unittest.TestCase):
    def test_reformulate_and_clarify_on_one_line_are_one_objection(self) -> None:
        src = sources()
        recruiter, _ = cv_jury.ground(
            {
                "objections": [
                    objection(
                        "L5",
                        "clarify",
                        severity="minor",
                        text="Presented results to 12 managers in a review",
                    )
                ]
            },
            "recruiter",
            src,
        )
        manager, _ = cv_jury.ground(
            {
                "objections": [
                    objection("L5", "rewrite", text="Presented weekly results to 12 managers")
                ]
            },
            "manager",
            src,
        )
        merged = cv_jury.merge({"recruiter": recruiter, "manager": manager}, src)
        self.assertEqual(len(merged), 1)
        self.assertEqual(
            (merged[0]["judges"], merged[0]["severity"]), (["recruiter", "manager"], "important")
        )
        self.assertEqual(merged[0]["correction"]["text"], "Presented weekly results to 12 managers")

    def test_the_same_correction_from_two_judges_is_one_objection(self) -> None:
        src = sources()
        ats, _ = cv_jury.ground(
            {"objections": [objection("L5", "remove", severity="minor", reason="Hors sujet.")]},
            "ats",
            src,
        )
        manager, _ = cv_jury.ground(
            {
                "objections": [
                    objection("L5", "remove", severity="blocking", reason="Indéfendable."),
                    objection("L8", "clarify", text="Languages: Python, SQL, C++"),
                ]
            },
            "manager",
            src,
        )
        merged = cv_jury.merge({"ats": ats, "manager": manager}, src)
        self.assertEqual([o["id"] for o in merged], ["o1", "o2"])
        first = merged[0]
        self.assertEqual((first["line"], first["severity"]), ("xp2", "blocking"))
        self.assertEqual(first["judges"], ["ats", "manager"])
        self.assertEqual(
            first["reasons"],
            [
                {"judge": "ats", "reason": "Hors sujet.", "severity": "minor"},
                {"judge": "manager", "reason": "Indéfendable.", "severity": "blocking"},
            ],
        )
        self.assertEqual(merged[1]["line"], "sk")


# --- le job ---------------------------------------------------------------------------------

ANSWERS = {
    "ats": {
        "objections": [
            objection("L8", "clarify", severity="blocking", text="Languages: Python, SQL, C++"),
            objection("L8", "clarify", text="Languages: Python, SQL, Java"),
        ]
    },
    "recruiter": {"objections": [objection("L9", "remove", severity="minor")]},
    "manager": {
        "objections": [objection("L5", "rewrite", text="Presented results to 12 managers weekly")]
    },
}


class FakeModel(llm.LLMClient):
    def __init__(self, *, billed: bool, fail: Exception | None = None, answer: dict | None = None):
        super().__init__(model="claude-haiku-5-5")
        self.billed, self.name = billed, ("sdk" if billed else "claude-cli")
        self.fail, self.answer = fail, answer
        self.seen: list[tuple[str, str]] = []
        # Les trois Juges doivent être EN MÊME TEMPS dans leur appel : sinon la barrière cède.
        self.together = threading.Barrier(3, timeout=5) if answer is None and not fail else None
        self.threads: set[int] = set()
        self._seen_lock = threading.Lock()

    def _call(self, system: str, user: str, max_out: int, schema: dict | None) -> Completion:
        with self._seen_lock:
            self.seen.append((system, user))
            if cv_jury.CHIEF_TAG not in system:
                self.threads.add(threading.get_ident())
        if cv_jury.CHIEF_TAG in system and not self.fail:
            # Le chef du jury (02/11) range l'ordre de bataille après les trois Juges.
            return Completion(
                text=json.dumps({"battle": []}),
                input_tokens=2000,
                output_tokens=200,
                cost_usd=0.0005,
            )
        if self.fail:
            raise self.fail
        if self.together is not None:
            self.together.wait()
        if self.answer is not None:
            payload = self.answer
        else:
            judge = next(j for j in cv_jury.JUDGES if cv_jury.JUDGE_TAG[j] in system)
            payload = ANSWERS[judge]
        return Completion(
            text=json.dumps(payload), input_tokens=8000, output_tokens=1200, cost_usd=0.002
        )


class CvJuryJobTests(unittest.TestCase):
    def setUp(self) -> None:
        self.env = mock.patch.dict(
            os.environ, {"ALLOWED_EMAIL": OWNER, "KAIRO_SPEND_CAP_USD": "50"}
        )
        self.env.start()
        os.environ.pop(plans.CV_PUBLIC_ENV, None)
        self.store = {
            "kairo_users": [{"id": "u1", "email": EXT}, {"id": "u0", "email": OWNER}],
            # Kairo payant (paywall, 140) : un compte public a un abonnement en cours.
            "subscription": [{"user_id": "u1", "plan": plans.PRO, "status": "active"}],
            "llm_quota": [],
            "llm_usage": [],
            "llm_job": [],
            "opportunity": [{"id": "opp1", "owner_only": False, **OFFER}],
            "cv_line": [{"id": "xp1", "user_id": "u1", "sheet": SHEETS["xp1"]}],
            "cv_adaptation": [self._adaptation("a1", "u1"), self._adaptation("a9", "u9")],
        }
        self.db = FakeDb(self.store)
        self.logs: list[str] = []

    def tearDown(self) -> None:
        self.env.stop()

    @staticmethod
    def _adaptation(aid: str, user: str, **extra) -> dict:
        return {
            "id": aid,
            "user_id": user,
            "opportunity_id": "opp1",
            "base": base(),
            "jury_status": "queued",
            "jury_requested_at": "2026-10-21T08:00:00+00:00",
            "jury_at": None,
            "jury_model": None,
            "jury_retry_at": None,
            "objections": [],
            "request": None,
            "request_status": None,
            "request_count": 0,
            "request_at": None,
            "request_corrections": [],
            "decisions": {},
            "manual": [],
            "header": {"name": "Camille Martin", "email": "camille@example.org"},
            **extra,
        }

    def _job(self, user: str = "u1", backend: str = routing.SDK) -> dict:
        job = {
            "id": f"job-{len(self.store['llm_job'])}",
            "user_id": user,
            "kind": "cv_jury",
            "payload": {},
            "backend": backend,
            "status": "queued",
            "attempts": 0,
            "created_at": datetime.now(UTC).isoformat(),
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

    def _row(self, aid: str = "a1") -> dict:
        return next(r for r in self.store["cv_adaptation"] if r["id"] == aid)

    def test_three_judges_in_parallel_one_pass_counted_once(self) -> None:
        model = FakeModel(billed=True)
        self.assertEqual(self._run(self._job(), model), "done")
        row = self._row()
        self.assertEqual(row["jury_status"], "done")
        self.assertEqual(row["jury_model"], "claude-haiku-5-5")
        # Les trois Juges en même temps, puis le chef du jury (ordre de bataille, 02/11).
        self.assertEqual(len(model.seen), 4)
        self.assertEqual(len(model.threads), 3)
        lines = [
            (o["line"], o["correction"] and o["correction"]["action"]) for o in row["objections"]
        ]
        self.assertEqual(
            lines, [("sk", "clarify"), ("xp2", "rewrite"), ("sk", None), ("ac", "remove")]
        )
        self.assertEqual(row["objections"][2]["dropped"]["why"], "skill")
        # Une passe = 1 du quota « fiches de Mon CV », même pour trois appels.
        self.assertEqual(
            [(u["kind"], u["items"]) for u in self.store["llm_usage"]], [("cv_jury", 1)]
        )
        # Le worker ne lit jamais l'en-tête (coordonnées) et n'écrit ni décision ni correction.
        self.assertEqual(row["decisions"], {})
        for _, user in model.seen:
            self.assertNotIn("Camille", user)
            self.assertNotIn("camille@example.org", user)
        # L'Adaptation d'un autre compte n'est pas lue.
        self.assertEqual(self._row("a9")["jury_status"], "queued")

    def test_the_owner_goes_through_his_subscription_without_usage(self) -> None:
        self.store["cv_adaptation"][0]["user_id"] = "u0"
        self.store["cv_line"][0]["user_id"] = "u0"
        self.assertEqual(self._run(self._job("u0", routing.CLI), FakeModel(billed=False)), "done")
        self.assertEqual(self._row()["jury_status"], "done")
        self.assertEqual(self.store["llm_usage"], [])

    def test_out_of_quota_no_jury_and_the_screen_says_so(self) -> None:
        first = (
            datetime.now(UTC).replace(day=1, hour=0, minute=0, second=1, microsecond=0).isoformat()
        )
        limit = plans.LIMITS[plans.PRO]["cv_sheets_per_month"]
        self.store["llm_usage"] += [
            {
                "user_id": "u1",
                "kind": "cv_sheet",
                "items": 1,
                "cost_usd": 0.0001,
                "created_at": first,
            }
        ] * limit
        model = FakeModel(billed=True)
        self._run(self._job(), model)
        self.assertEqual(model.seen, [])
        row = self._row()
        self.assertEqual(row["jury_status"], "quota")
        self.assertIsNotNone(row["jury_retry_at"])

    def test_public_accounts_can_be_switched_off(self) -> None:
        with mock.patch.dict(os.environ, {plans.CV_PUBLIC_ENV: "0"}):
            self._run(self._job(), FakeModel(billed=True))
        self.assertEqual(self._row()["jury_status"], "closed")

    def test_a_reserved_offer_is_never_read_for_another_account(self) -> None:
        self.store["opportunity"][0]["owner_only"] = True
        model = FakeModel(billed=True)
        self._run(self._job(), model)
        self.assertEqual(model.seen, [])
        self.assertEqual(self._row()["jury_status"], "error")

    def test_a_model_failure_is_told_and_never_logs_the_cv(self) -> None:
        self._run(self._job(), FakeModel(billed=True, fail=RuntimeError("Atelier Rhône a planté")))
        self.assertEqual(self._row()["jury_status"], "error")
        journal = "\n".join(self.logs) + json.dumps(self.store["llm_job"])
        self.assertNotIn("Atelier", journal)
        self.assertNotIn("pandas", journal)

    def test_the_request_becomes_corrections_counted_in_the_same_pass(self) -> None:
        row = self._row()
        row.update(
            jury_status="done",
            objections=[{"id": "o1"}],
            request="Remonte le simulateur avant l'expérience, mets Jan 2028",
            request_status="queued",
            request_count=1,
            request_corrections=[
                {
                    "id": "d1",
                    "line": "xp2",
                    "severity": None,
                    "judges": ["request"],
                    "reasons": [],
                    "correction": None,
                }
            ],
        )
        answer = {
            "corrections": [
                {"line": "L6", "action": "move", "before": "L3", "reason": "Demandé."},
                {
                    "line": "L1",
                    "action": "clarify",
                    "text": "Université du Léman · Expected Graduation: Jan 2028",
                    "reason": "Demandé.",
                },
                {
                    "line": "L8",
                    "action": "clarify",
                    "text": "Languages: Python, SQL, Rust",
                    "reason": "x",
                },
            ]
        }
        model = FakeModel(billed=True, answer=answer)
        self.assertEqual(self._run(self._job(), model), "done")
        self.assertEqual(len(model.seen), 1)
        self.assertIn("Remonte le simulateur", model.seen[0][1])
        row = self._row()
        self.assertEqual(row["request_status"], "done")
        self.assertEqual(row["objections"], [{"id": "o1"}])  # le jury n'est pas rejoué
        # Les Corrections de la demande s'AJOUTENT aux précédentes (les décisions prises restent valables).
        got = [
            (c["id"], c["line"], c["correction"] and c["correction"]["action"])
            for c in row["request_corrections"]
        ]
        self.assertEqual(
            got,
            [
                ("d1", "xp2", None),
                ("d2", "pr", "move"),
                ("d3", "ed", "clarify"),
                ("d4", "sk", None),
            ],
        )
        self.assertEqual(row["request_corrections"][2]["correction"]["unsourced"], [])
        self.assertEqual(row["request_corrections"][3]["dropped"]["why"], "skill")
        # La demande coûte, mais ne compte pas un nouveau jury.
        self.assertEqual(
            [(u["kind"], u["items"]) for u in self.store["llm_usage"]], [("cv_jury", 0)]
        )

    def test_a_request_without_a_read_jury_never_calls_the_model(self) -> None:
        self._row().update(
            jury_status="quota", request="Remonte le projet", request_status="queued"
        )
        model = FakeModel(billed=True, answer={"corrections": []})
        self._run(self._job(), model)
        self.assertEqual(model.seen, [])
        self.assertEqual(self._row()["request_status"], "quota")


class WitnessTests(unittest.TestCase):
    def test_the_objection_shape_is_the_one_the_app_reads(self) -> None:
        """Le témoin que l'app relit (cv-adapt.test.mts) est ce que le worker écrit."""
        src = sources()
        by_judge = {j: cv_jury.ground(ANSWERS[j], j, src)[0] for j in cv_jury.JUDGES}
        written = json.loads((FIXTURES / "objections.json").read_text(encoding="utf-8"))
        self.assertEqual(cv_jury.merge(by_judge, src), written["objections"])


class MaskWitnessTests(unittest.TestCase):
    def test_what_leaves_for_a_model_is_masked_the_same_by_the_mcp(self) -> None:
        """Le témoin que le MCP relit (src/kairo/cv-mask.test.mts) : les mêmes notes et coordonnées
        retirées des sorties de ses outils « Mon CV » que dans ce que lit le Jury."""
        written = json.loads((FIXTURES / "masks.json").read_text(encoding="utf-8"))
        for case in written["cases"]:
            self.assertEqual(cv_jury.mask_notes_text(case["text"]), case["masked"], case["text"])


class PlanTests(unittest.TestCase):
    def test_a_jury_pass_counts_in_the_cv_quota(self) -> None:
        self.assertEqual(plans.QUOTA_BY_KIND["cv_jury"], plans.QUOTA_BY_KIND["cv_sheet"])


if __name__ == "__main__":
    unittest.main()
