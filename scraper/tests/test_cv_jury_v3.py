"""« Mon CV », jury refait le 02/11 (complément de Ben au brief cv-v3) : le rendu fait à la main
le 20/10 sur son CV contre Barclays, pour tout le monde.

  · chaque Juge dit son VERDICT en une phrase claire (« passe, mais de justesse sur les
    mots-clés ») — jamais un chiffre que ni le CV ni l'offre ne donnent ;
  · un « chef du jury » range ensuite l'ORDRE DE BATAILLE : de 3 à 6 Corrections, de la plus
    rentable à la moins rentable, en disant si chacune vaut pour toutes les candidatures ou
    seulement pour cette offre (ou ces Cibles) — il ne cite que des Objections existantes ;
  · le Crible lit le CV de base contre les Cibles (intitulé, mots-clés, entreprises rêve et
    cible), jamais contre une offre, et l'écrit comme le Jury d'une offre.
Aucun appel réel. Le CV, l'offre et les Cibles sont fictifs.
"""

from __future__ import annotations

import json
import threading
import unittest
from unittest import mock

import cv_jury
import llm_worker
from scoring import llm, routing
from scoring.backends import Completion
from tests import test_cv_jury as jury_tests
from tests.test_cv_jury import ANSWERS, OFFER, PROFILE, SHEETS, base, objection

TARGETS = {
    "headline": "Stage SWE ou quant",
    "keywords": ["C++", "low latency"],
    "companies": [{"company": "Jane Street", "tier": 1}, {"company": "Optiver", "tier": 2}],
}


def sources(**kw) -> cv_jury.Sources:
    return cv_jury.Sources.of(base(), SHEETS, PROFILE, kw.pop("offer", OFFER), **kw)


class VerdictTests(unittest.TestCase):
    def test_each_judge_says_its_verdict_in_one_clear_sentence(self) -> None:
        answer = {
            "verdict": "Passe, mais de justesse sur les mots-clés.\nIl manque Java.",
            "objections": [objection("L8", "clarify", text="Languages: Python, SQL")],
        }
        self.assertEqual(
            cv_jury.verdict_of(answer, sources()),
            "Passe, mais de justesse sur les mots-clés. Il manque Java.",
        )

    def test_a_verdict_never_invents_a_figure(self) -> None:
        # « 60 % » n'est ni dans le CV, ni dans les notes, ni dans l'offre : pas de verdict.
        answer = {"verdict": "Rejet à 60 % de chances.", "objections": []}
        self.assertIsNone(cv_jury.verdict_of(answer, sources()))
        # « 12 » est dans le CV : il peut le citer.
        answer = {"verdict": "Intéressé par les 12 managers, mais il va appuyer.", "objections": []}
        self.assertIsNotNone(cv_jury.verdict_of(answer, sources()))

    def test_a_long_verdict_is_cut_at_a_word_never_mid_word(self) -> None:
        long = "Passe de justesse : " + "le CV parle peu de dashboards et de visualisation " * 8
        got = cv_jury.verdict_of({"verdict": long}, sources())
        self.assertLessEqual(len(got), cv_jury.MAX_VERDICT)
        self.assertTrue(got.endswith("…"))
        self.assertIn(got[:-1].rstrip().split(" ")[-1], long.split(" "))

    def test_a_missing_or_masked_verdict_is_none(self) -> None:
        self.assertIsNone(cv_jury.verdict_of({"objections": []}, sources()))
        self.assertIsNone(cv_jury.verdict_of({"verdict": "Note ⟦G1⟧ faible"}, sources()))
        self.assertIsNone(
            cv_jury.verdict_of({"verdict": "Écris-lui à tresor@echecs.example"}, sources())
        )

    def test_the_judges_answer_in_a_direct_tone_specific_to_the_sector(self) -> None:
        for judge in cv_jury.JUDGES:
            prompt = cv_jury.system_prompt(judge)
            self.assertIn("verdict", prompt)
            self.assertIn("tutoie", prompt)
            self.assertIn("secteur", prompt)
            self.assertIn("une ou deux phrases", prompt)
            self.assertIn("25 mots au plus", prompt)


class BattleTests(unittest.TestCase):
    def merged(self) -> list[dict]:
        src = sources()
        by_judge = {j: cv_jury.ground(ANSWERS[j], j, src)[0] for j in cv_jury.JUDGES}
        return cv_jury.merge(by_judge, src)

    def test_the_battle_order_cites_existing_objections_only(self) -> None:
        objections = self.merged()  # o1 … o4 (o3 sans correction)
        answer = {
            "battle": [
                {
                    "id": "o2",
                    "scope": "everywhere",
                    "why": "Le chiffre que tu ne sauras pas défendre.",
                },
                {"id": "o9", "scope": "here", "why": "N'existe pas."},
                {"id": "o1", "scope": "here", "why": "C++ est demandé par l'offre."},
                {"id": "o1", "scope": "here", "why": "Doublon."},
                {"id": "o4", "scope": "partout", "why": "Portée inconnue."},
            ]
        }
        battle = cv_jury.ground_battle(answer, objections, sources())
        self.assertEqual(
            battle,
            [
                {
                    "id": "o2",
                    "scope": "everywhere",
                    "why": "Le chiffre que tu ne sauras pas défendre.",
                },
                {"id": "o1", "scope": "here", "why": "C++ est demandé par l'offre."},
                {"id": "o4", "scope": None, "why": "Portée inconnue."},
            ],
        )

    def test_the_battle_order_only_lists_objections_with_a_correction(self) -> None:
        objections = self.merged()
        without = next(o for o in objections if o["correction"] is None)
        battle = cv_jury.ground_battle(
            {"battle": [{"id": without["id"], "scope": "here", "why": "x"}]}, objections, sources()
        )
        self.assertEqual(battle, [])

    def test_six_steps_at_most_and_no_invented_figure(self) -> None:
        objections = [
            {
                "id": f"o{i}",
                "line": None,
                "severity": "minor",
                "judges": ["ats"],
                "reasons": [],
                "correction": {"action": "remove"},
            }
            for i in range(1, 10)
        ]
        answer = {
            "battle": [{"id": f"o{i}", "scope": "here", "why": "Gain net."} for i in range(1, 10)]
        }
        self.assertEqual(len(cv_jury.ground_battle(answer, objections, sources())), 6)
        answer = {
            "battle": [{"id": "o1", "scope": "here", "why": "Te fait gagner 40 % d'entretiens."}]
        }
        self.assertEqual(
            cv_jury.ground_battle(answer, objections, sources()),
            [{"id": "o1", "scope": "here", "why": ""}],
        )

    def test_the_chief_reads_the_merged_objections_and_the_offer(self) -> None:
        prompt = cv_jury.battle_prompt(sources(), self.merged())
        self.assertIn("o1 [", prompt)
        self.assertIn("Nordlys Bank", prompt)
        self.assertIn("Languages: Python, SQL", prompt)
        system = cv_jury.battle_system_prompt()
        self.assertIn(cv_jury.CHIEF_TAG, system)
        self.assertIn("rentable", system)
        self.assertIn("everywhere", system)


class MergeSeverityTests(unittest.TestCase):
    def test_each_judge_keeps_its_own_severity_when_objections_merge(self) -> None:
        src = sources()
        ats, _ = cv_jury.ground(
            {"objections": [objection("L5", "remove", severity="blocking", reason="Hors sujet.")]},
            "ats",
            src,
        )
        manager, _ = cv_jury.ground(
            {"objections": [objection("L5", "remove", severity="minor", reason="Peu utile.")]},
            "manager",
            src,
        )
        merged = cv_jury.merge({"ats": ats, "manager": manager}, src)
        self.assertEqual(merged[0]["severity"], "blocking")
        self.assertEqual(
            [(r["judge"], r["severity"]) for r in merged[0]["reasons"]],
            [("ats", "blocking"), ("manager", "minor")],
        )


class MoveTests(unittest.TestCase):
    def test_moving_an_entry_before_a_bullet_means_before_its_entry(self) -> None:
        # Le recruteur vise une puce de l'entrée devant laquelle il veut passer : la règle prend son entrée.
        kept, rejected = cv_jury.ground(
            {"objections": [objection("L6", "move", before="L4")]}, "recruiter", sources()
        )
        self.assertEqual(rejected, 0)
        self.assertEqual(
            kept[0]["correction"],
            {"action": "move", "before": "xp", "after": None, "scope": "section"},
        )


class CribleTests(unittest.TestCase):
    def test_the_crible_reads_the_targets_never_an_offer(self) -> None:
        src = sources(offer=cv_jury.targets_offer(TARGETS))
        prompt = cv_jury.user_prompt(src)
        self.assertIn("Ce que la personne vise", prompt)
        self.assertIn("Stage SWE ou quant", prompt)
        self.assertIn("Jane Street (entreprise rêve)", prompt)
        self.assertIn("Optiver (entreprise cible)", prompt)
        self.assertNotIn("L'offre :", prompt)
        for judge in cv_jury.JUDGES:
            self.assertIn("ses Cibles", cv_jury.system_prompt(judge, scope="base"))
            self.assertNotIn("CETTE offre", cv_jury.system_prompt(judge, scope="base"))
        self.assertNotIn("pour cette offre", cv_jury.request_system_prompt("base"))
        self.assertIn("ne les recopie jamais", cv_jury.system_prompt("recruiter"))

    def test_without_targets_the_cv_is_read_for_what_it_describes(self) -> None:
        empty = cv_jury.targets_offer({"headline": "", "keywords": [], "companies": []})
        prompt = cv_jury.user_prompt(sources(offer=empty))
        self.assertIn("n'a pas encore dit ce qu'elle vise", prompt)

    def test_the_targets_are_never_a_source(self) -> None:
        src = sources(offer=cv_jury.targets_offer(TARGETS))
        kept, _ = cv_jury.ground(
            {
                "objections": [
                    objection("L8", "clarify", text="Languages: Python, SQL, low latency")
                ]
            },
            "ats",
            src,
        )
        self.assertIsNone(kept[0]["correction"])
        self.assertEqual(kept[0]["dropped"]["why"], "skill")


CHIEF = {
    "battle": [
        {"id": "o1", "scope": "here", "why": "C++ est le mot-clé de l'offre."},
        {"id": "o4", "scope": "everywhere", "why": "Une coordonnée n'a rien à faire sur un CV."},
    ]
}
VERDICTS = {
    "ats": "Passe, mais de justesse.",
    "recruiter": "Hésiterait sur une ligne.",
    "manager": "Intéressé, mais il va appuyer.",
}


class FullModel(llm.LLMClient):
    """Les trois Juges en même temps, puis le chef du jury."""

    def __init__(self, *, chief_fails: bool = False):
        super().__init__(model="claude-haiku-5-5")
        self.billed, self.name = True, "sdk"
        self.chief_fails = chief_fails
        self.seen: list[tuple[str, str]] = []
        self.together = threading.Barrier(3, timeout=5)
        self._lock = threading.Lock()

    def _call(self, system: str, user: str, max_out: int, schema: dict | None) -> Completion:
        with self._lock:
            self.seen.append((system, user))
        if cv_jury.CHIEF_TAG in system:
            if self.chief_fails:
                raise RuntimeError("chef muet")
            payload = CHIEF
        else:
            self.together.wait()
            judge = next(j for j in cv_jury.JUDGES if cv_jury.JUDGE_TAG[j] in system)
            payload = {"verdict": VERDICTS[judge], **ANSWERS[judge]}
        return Completion(
            text=json.dumps(payload), input_tokens=8000, output_tokens=1200, cost_usd=0.002
        )


class JobTests(unittest.TestCase):
    # Le banc du job de test_cv_jury.py, sans hériter de ses tests.
    setUp = jury_tests.CvJuryJobTests.setUp
    tearDown = jury_tests.CvJuryJobTests.tearDown
    _adaptation = staticmethod(jury_tests.CvJuryJobTests._adaptation)
    _job = jury_tests.CvJuryJobTests._job
    _row = jury_tests.CvJuryJobTests._row

    def _run_full(self, model: FullModel) -> str:
        job = self._job()
        with mock.patch.object(
            routing,
            "resolve_for_user",
            return_value=routing.Route("client@example.com", routing.SDK, model, []),
        ):
            return llm_worker.run_job(self.db, job, routing.SDK, log=self.logs.append)

    def test_the_pass_writes_verdicts_and_battle_order_counted_once(self) -> None:
        model = FullModel()
        self.assertEqual(self._run_full(model), "done")
        row = self._row()
        self.assertEqual(row["verdicts"], VERDICTS)
        self.assertEqual(row["battle"], CHIEF["battle"])
        # Trois Juges puis le chef : quatre appels, une passe du quota.
        self.assertEqual(len(model.seen), 4)
        self.assertEqual(
            [(u["kind"], u["items"]) for u in self.store["llm_usage"]], [("cv_jury", 1)]
        )

    def test_a_silent_chief_leaves_the_battle_to_the_code(self) -> None:
        self.assertEqual(self._run_full(FullModel(chief_fails=True)), "done")
        row = self._row()
        self.assertEqual(row["jury_status"], "done")
        # Rangé par le code : Gravité d'abord, sans dire la portée (le chef seul la juge).
        self.assertEqual(
            [b["id"] for b in row["battle"]],
            [o["id"] for o in row["objections"] if o["correction"]][:6],
        )
        self.assertTrue(all(b["scope"] is None for b in row["battle"]))

    def test_the_crible_is_read_against_the_targets(self) -> None:
        crible = self._adaptation("c1", "u1", scope="base", opportunity_id=None, targets=TARGETS)
        self.store["cv_adaptation"] = [crible]
        model = FullModel()
        self.assertEqual(self._run_full(model), "done")
        row = self._row("c1")
        self.assertEqual(row["jury_status"], "done")
        judges = [user for system, user in model.seen if cv_jury.CHIEF_TAG not in system]
        self.assertTrue(all("Stage SWE ou quant" in u and "Nordlys" not in u for u in judges))


if __name__ == "__main__":
    unittest.main()
