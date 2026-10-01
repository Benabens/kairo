"""« Candidater », passe d'épure (28/09) : correspondance des listes sans deviner, empreinte
du profil (dossier périmé), replanification qui garde les valeurs de Ben, réponses
sensibles (défaut du profil local, voir test_apply_sensitive.py pour la décision du 01/10),
et l'exécuteur sur une réplique des listes « maison »."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

from apply import profile as prof
from apply.planner import Planner, dossier_hash
from apply_plan import replan_payload

FIXTURES = Path(__file__).parent / "fixtures"
SCHEMA = json.loads(
    (FIXTURES / "greenhouse_janestreet_8589868002.json").read_text(encoding="utf-8")
)
EPFL_VALUE = "EPFL — Swiss Federal Institute of Technology in Lausanne"
PROFILE = {
    "identity": {"first_name": "Test", "last_name": "Candidat", "email": "t@example.com"},
    "education": {
        "school": EPFL_VALUE,
        "school_aliases": ["École Polytechnique Fédérale de Lausanne"],
        "degree": "Bachelor of Science",
        "field": "Communication Systems",
    },
    "work_authorization": {"GB": {"authorized": "no", "sponsorship_required": "yes"}},
}


class OptionMatchingTests(unittest.TestCase):
    OPTIONS = ["Ecole Polytechnique", "Ecole Polytechnique Fédérale de Lausanne", "ETH Zurich"]

    def test_epfl_variants_match_the_real_option(self) -> None:
        for alias in (
            "EPFL",
            "École Polytechnique Fédérale de Lausanne",
            "Ecole Polytechnique Federale de Lausanne",
            "ecole polytechnique fédérale DE lausanne.",
        ):
            with self.subTest(alias=alias):
                wanted = prof.variants(EPFL_VALUE, [alias])
                expected = None if alias == "EPFL" else self.OPTIONS[1]
                self.assertEqual(prof.best_option(self.OPTIONS, wanted), expected)

    def test_never_a_substring_guess(self) -> None:
        # « Ecole Polytechnique » est une AUTRE école : jamais retenue pour l'EPFL.
        self.assertIsNone(prof.best_option(self.OPTIONS, prof.variants(EPFL_VALUE)))
        self.assertIsNone(
            prof.best_option(["Electrical Engineering", "Other"], ["Communication Systems"])
        )
        majors = ["Computer Science and Electrical Engineering", "Electrical Engineering"]
        self.assertEqual(
            prof.best_option(majors, ["electrical engineering"]), "Electrical Engineering"
        )

    def test_same_words_in_another_order(self) -> None:
        self.assertEqual(
            prof.best_option(
                ["Lausanne Federal Institute of Technology"],
                ["Federal Institute of Technology Lausanne"],
            ),
            "Lausanne Federal Institute of Technology",
        )


class FingerprintTests(unittest.TestCase):
    def test_changes_with_any_answer_of_the_profile_sensitive_ones_included(self) -> None:
        # Décision du 01/10 : une réponse sensible fermée est pré-remplie dans le dossier,
        # il doit donc être re-préparé quand elle change (plus seulement quand elle apparaît).
        base = prof.fingerprint(PROFILE)
        public = json.loads(json.dumps(PROFILE))
        public["education"]["field"] = "Computer Science"
        self.assertNotEqual(prof.fingerprint(public), base)
        answered = json.loads(json.dumps(PROFILE))
        answered["work_authorization"]["GB"]["authorized"] = "yes"
        self.assertNotEqual(prof.fingerprint(answered), base)
        self.assertEqual(prof.fingerprint(json.loads(json.dumps(PROFILE))), base)

    def test_dossier_carries_the_fingerprint(self) -> None:
        d = Planner(PROFILE, {}).build(SCHEMA, token="janestreet", job_id="8589868002")
        self.assertEqual(d["profile_fingerprint"], prof.fingerprint(PROFILE))


class SensitiveTests(unittest.TestCase):
    def test_without_a_local_answer_nothing_is_guessed(self) -> None:
        d = Planner(PROFILE, {}).build(SCHEMA, token="janestreet", job_id="8589868002")
        visa = next(f for f in d["fields"] if f["label"] == "Visitor Visa")
        self.assertEqual(visa["kind"], "sensitive")
        self.assertFalse(visa["answered"])
        self.assertEqual(visa["value"], "")
        self.assertEqual(visa["profile_key"], "work_authorization.visitor_visa_required")

    def test_the_local_answer_is_the_prefilled_default(self) -> None:
        # Jane Street, 01/10 : « Visitor Visa = No » est dans le profil local de Ben.
        profile = json.loads(json.dumps(PROFILE))
        profile["work_authorization"]["visitor_visa_required"] = "no"
        d = Planner(profile, {}).build(SCHEMA, token="janestreet", job_id="8589868002")
        visa = next(f for f in d["fields"] if f["label"] == "Visitor Visa")
        self.assertEqual((visa["value"], visa["answered"]), ("No", True))

    def test_answer_comes_from_the_local_profile(self) -> None:
        self.assertEqual(
            prof.sensitive_answer("Are you legally authorized to work in the UK?", PROFILE), "No"
        )
        self.assertEqual(
            prof.sensitive_answer("Will you require sponsorship in the UK?", PROFILE), "Yes"
        )
        self.assertIsNone(prof.sensitive_answer("Visitor Visa", PROFILE))


class ReplanTests(unittest.TestCase):
    def setUp(self) -> None:
        self.planner = Planner(PROFILE, {})
        self.first = self.planner.build(SCHEMA, token="janestreet", job_id="8589868002")

    def test_ben_values_survive_a_replan(self) -> None:
        prev = json.loads(json.dumps(self.first))
        hear = next(f for f in prev["fields"] if f["key"] == "question_36909373002")
        hear.update(value="Other...", edited=True)
        first = next(f for f in prev["fields"] if f["key"] == "first_name")
        first.update(value="Benji", edited=True)
        again = self.planner.build(
            SCHEMA, token="janestreet", job_id="8589868002", previous=prev
        )
        by = {f["key"]: f for f in again["fields"]}
        self.assertEqual(by["question_36909373002"]["value"], "Other...")
        self.assertTrue(by["question_36909373002"]["edited"])
        self.assertEqual(by["first_name"]["value"], "Benji")

    def test_approved_stays_approved_only_if_nothing_changed(self) -> None:
        prev_row = {
            "apply_status": "approved",
            "dossier_hash": dossier_hash(self.first),
            "approved_at": "2026-09-27T10:00:00+00:00",
            "dossier": self.first,
        }
        same = replan_payload(self.first, prev_row)
        self.assertEqual(same["apply_status"], "approved")
        self.assertEqual(same["approved_at"], "2026-09-27T10:00:00+00:00")
        changed = json.loads(json.dumps(self.first))
        next(f for f in changed["fields"] if f["key"] == "first_name")["value"] = "Autre"
        changed["hash"] = dossier_hash(changed)
        moved = replan_payload(changed, prev_row)
        self.assertIn(moved["apply_status"], ("drafted", "ready"))
        self.assertIsNone(moved["approved_at"])


class CustomDropdownTests(unittest.TestCase):
    """Régression B2/B3 : option exacte, alias, liste refermée, même liste visée deux fois."""

    @classmethod
    def setUpClass(cls) -> None:
        try:
            from playwright.sync_api import sync_playwright
        except ImportError:  # pragma: no cover
            raise unittest.SkipTest("playwright absent") from None
        cls._pw = sync_playwright().start()
        try:
            cls._browser = cls._pw.chromium.launch(headless=True)
        except Exception as exc:  # pragma: no cover — navigateur non installé
            cls._pw.stop()
            raise unittest.SkipTest(f"chromium indisponible : {exc}") from None

    @classmethod
    def tearDownClass(cls) -> None:
        cls._browser.close()
        cls._pw.stop()

    def setUp(self) -> None:
        from apply_runner import FormFiller

        self.page = self._browser.new_page()
        self.page.goto((FIXTURES / "custom_dropdown.html").as_uri())
        self.filler = FormFiller(self.page, profile=PROFILE, log=lambda _m: None)

    def tearDown(self) -> None:
        self.page.close()

    def field(self, key: str, label: str, role: str) -> dict:
        return {"key": key, "label": label, "field_name": key, "type": "input_text", "role": role}

    def test_alias_picks_the_exact_school_and_the_second_field_is_not_retyped(self) -> None:
        self.filler.fill(self.field("q1", "Enter your college/university", "school"), EPFL_VALUE)
        self.filler.fill(self.field("q2", "Candidate: college/university", "school"), EPFL_VALUE)
        self.assertEqual(
            self.page.locator("input[name='college']").input_value(),
            "Ecole Polytechnique Fédérale de Lausanne",
        )
        self.assertEqual(self.filler.report["q1"]["status"], "filled")
        self.assertEqual(self.filler.report["q2"]["status"], "same_target")
        self.assertEqual(self.page.locator(".standard-dropdown.open").count(), 0)

    def test_exact_option_not_the_first_that_contains_it(self) -> None:
        self.filler.fill(self.field("m", "Major", "major"), "Electrical Engineering")
        self.assertEqual(
            self.page.locator("input[name='major']").input_value(), "Electrical Engineering"
        )

    def test_sensitive_field_report_keeps_only_the_status(self) -> None:
        # Réponse sensible rendue en liste « maison », option écrite autrement (casse,
        # ponctuation) : l'option retenue ne doit JAMAIS finir dans le rapport (en base).
        field = dict(self.field("q_eeo", "Gender", ""), field_name="major", kind="sensitive")
        self.filler.fill(field, "electrical engineering")
        self.assertEqual(self.filler.report["q_eeo"], {"status": "filled"})
        missing = self.field("q_eeo2", "Gender (again)", "")
        missing["kind"] = "sensitive"
        self.page.goto((FIXTURES / "custom_dropdown.html").as_uri())
        self.filler = type(self.filler)(self.page, profile=PROFILE, log=lambda _m: None)
        self.filler.fill(dict(missing, field_name="major"), "Prefer not to say")
        self.assertEqual(self.filler.report["q_eeo2"], {"status": "no_option"})
        self.assertNotIn("Prefer not to say", " ".join(self.filler.problems))

    def test_no_match_reports_the_form_options_and_chooses_nothing(self) -> None:
        self.filler.fill(self.field("m", "Major", "major"), "Communication Systems")
        entry = self.filler.report["m"]
        self.assertEqual(entry["status"], "no_option")
        self.assertIn("Electrical Engineering", entry["options"])
        self.assertEqual(self.page.locator("input[name='major']").input_value(), "")
        self.assertEqual(self.page.locator(".standard-dropdown.open").count(), 0)
        # La liste refermée, la suivante reste utilisable (plus de Timeout 30 s).
        self.filler.fill(self.field("q1", "College", "school"), EPFL_VALUE)
        self.assertEqual(self.filler.report["q1"]["status"], "filled")


if __name__ == "__main__":
    unittest.main()
