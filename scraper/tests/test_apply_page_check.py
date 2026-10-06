"""« Candidater » — l'essai à blanc juge la VRAIE page, pas les métadonnées de l'API.

Essai Jane Street du 01/10 (stage 8589868002) : « écarts : 0 » alors que la page était
fausse. Le sélecteur d'indicatif restait sur « +1 » avec « +33 7 69 95 30 33 » tapé à côté ;
« Do you have any recruiting timelines… », « Major / Field of study » et le mois de
« Approximately when do you expect to begin full time employment? » étaient requis (*) et
vides, alors que le dossier, construit depuis l'API Greenhouse, les disait facultatifs ou
ne les avait pas ; « Languages Spoken » (API) n'existe pas sur la page.

Fixture : le formulaire réel relevé le 03/10 (tests/fixtures/janestreet_apply_8589868002.html)
et le schéma réel de l'API (greenhouse_janestreet_8589868002.json).
"""

from __future__ import annotations

import copy
import json
import tempfile
import unittest
from pathlib import Path

from apply.planner import Planner, apply_survey, dossier_hash, page_survey, status_for
from tests.fakes import FakeDb

FIXTURES = Path(__file__).parent / "fixtures"
PAGE = (FIXTURES / "janestreet_apply_8589868002.html").as_uri()
SCHEMA = json.loads(
    (FIXTURES / "greenhouse_janestreet_8589868002.json").read_text(encoding="utf-8")
)
EPFL_VALUE = "EPFL — Swiss Federal Institute of Technology in Lausanne"
CV = Path(tempfile.gettempdir()) / "kairo-test-cv.pdf"
PHONE = "+33 7 69 95 30 33"
PROFILE = {
    "identity": {
        "first_name": "Test",
        "last_name": "Candidat",
        "email": "t@example.com",
        "phone": PHONE,
        "university_email": "test.candidat@epfl.ch",
    },
    "links": {"linkedin": "https://linkedin.com/in/test"},
    "education": {
        "school": EPFL_VALUE,
        "school_aliases": ["École Polytechnique Fédérale de Lausanne"],
        "degree": "Bachelor of Science",
        "field": "Communication Systems",
        "graduation_year": 2028,
        "high_school_year": 2024,
    },
    "employment": {"current": "EPFL — Teaching Assistant"},
    "documents": {"cv_general": str(CV)},
    "spoken_languages": ["French", "Spanish"],
}
MAJOR, TIMELINES, YEAR, LANGUAGES, VISA = (
    "question_36909379002",
    "question_38034068002",
    "question_36909381002",
    "question_36909387002[]",
    "question_38034075002",
)


def setUpModule() -> None:
    CV.write_bytes(b"%PDF-1.4\n%%EOF\n")


def quiet(_msg: str) -> None:
    pass


def jane_street_dossier() -> dict:
    """Le dossier tel que le planificateur le bâtit depuis l'API, avec les réponses que Ben
    avait données dans la fiche au 01/10 (source, entretien passé, visa)."""
    dossier = Planner(PROFILE, {}).build(SCHEMA, token="janestreet", job_id="8589868002")
    for f in dossier["fields"]:
        if f["label"] == "How did you hear about us?":
            f.update(value="LinkedIn", kind="choice", flag=None, edited=True)
        elif f["label"] == "Have you interviewed with Jane Street before?":
            f.update(value="No", kind="choice", flag=None, edited=True)
        elif f["key"] == VISA:
            f.update(value="No", answered=True, edited=True)
    return dossier


class PageTests(unittest.TestCase):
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
        self.page = self._browser.new_page(viewport={"width": 1280, "height": 1600})
        self.page.goto(PAGE)
        self.dossier = jane_street_dossier()

    def tearDown(self) -> None:
        self.page.close()

    def fill(self, dossier: dict | None = None):
        from apply_runner import fill_form

        return fill_form(self.page, (dossier or self.dossier)["fields"], PROFILE, log=quiet)


class PhoneTests(PageTests):
    def test_country_code_is_chosen_and_the_national_number_typed(self) -> None:
        filler = self.fill()
        shown = self.page.locator(".phone-country-code .preview-box .text").inner_text()
        self.assertEqual(shown.strip(), "+33")
        self.assertEqual(self.page.locator("#phone-number").input_value(), "7 69 95 30 33")
        self.assertEqual(self.page.locator("#phone").input_value(), PHONE)
        self.assertEqual(filler.report["phone"]["status"], "filled")


class GapTests(PageTests):
    """« écarts : 0 » était faux : un requis vide SUR LA PAGE, ou une valeur affichée autre
    que celle du dossier, est un écart."""

    def check(self, dossier: dict | None = None):
        from apply_runner import check_form

        dossier = dossier or self.dossier
        filler = self.fill(dossier)
        return check_form(self.page, dossier["fields"], filler, captcha=False)

    def test_required_on_the_page_and_empty_is_a_gap_even_if_the_api_says_optional(self) -> None:
        report, _survey = self.check()
        self.assertFalse(report["ok"])
        self.assertEqual(report["fields"][TIMELINES]["status"], "required_empty")
        self.assertEqual(
            report["fields"]["page:ft_employment_start_month"]["status"], "required_empty"
        )
        # La majeure du profil n'est pas une option : « pas dans la liste », requis et vide.
        self.assertEqual(report["fields"][MAJOR]["status"], "no_option")
        self.assertEqual(set(report["gaps"]), {TIMELINES, "page:ft_employment_start_month", MAJOR})

    def test_a_value_shown_differently_is_a_gap(self) -> None:
        from apply_runner import check_form

        filler = self.fill()
        # La page remet l'indicatif par défaut et réécrit un champ après coup.
        self.page.evaluate(
            """() => { const c = document.querySelector("input[name='phone_country_code']");
                       c.value = 'United States (+1)'; c.dispatchEvent(new Event('change'));
                       document.querySelector('#last_name').value = 'Autre'; }"""
        )
        report, _ = check_form(self.page, self.dossier["fields"], filler, captcha=False)
        self.assertEqual(report["fields"]["phone"]["status"], "mismatch")
        self.assertEqual(report["fields"]["last_name"]["status"], "mismatch")
        self.assertIn("phone", report["gaps"])

    def test_a_complete_page_has_no_gap(self) -> None:
        dossier = copy.deepcopy(self.dossier)
        # Le dossier corrigé par le relevé : sans « Languages Spoken », absent de la page.
        dossier["fields"] = [f for f in dossier["fields"] if f["key"] != LANGUAGES]
        for f in dossier["fields"]:
            if f["key"] == MAJOR:
                f.update(value="Computer Science", edited=True)
            elif f["key"] == TIMELINES:
                f.update(value="No", kind="choice", edited=True)
        dossier["fields"].append(
            {
                "key": "page:ft_employment_start_month",
                "label": "Approximately when do you expect to begin full time employment? — Month",
                "field_name": "ft_employment_start_month",
                "type": "multi_value_single_select",
                "required": True,
                "kind": "choice",
                "value": "January",
                "source": "page",
                "confidence": "high",
                "flag": None,
                "role": "ft_employment_start_month",
                "edited": True,
            }
        )
        report, _ = self.check(dossier)
        self.assertEqual(report["gaps"], [], report["fields"])
        self.assertTrue(report["ok"], report["fields"])


MONTH = "page:ft_employment_start_month"


class SurveyTests(PageTests):
    """Le relevé de l'essai corrige le dossier : requis, type et options RÉELS de la page."""

    def survey_of(self, dossier: dict) -> dict:
        from apply_runner import check_form

        filler = self.fill(dossier)
        _report, survey = check_form(self.page, dossier["fields"], filler, captcha=False)
        return page_survey(survey, gh_id="8589868002", url=PAGE)

    def corrected(self, dossier: dict) -> tuple[dict, list[dict]]:
        page = self.survey_of(dossier)
        fields, unplaced = apply_survey(dossier["fields"], page, PROFILE)
        return {f["key"]: f for f in fields}, unplaced

    def test_required_type_and_options_come_from_the_page(self) -> None:
        f, _ = self.corrected(self.dossier)
        major = f[MAJOR]
        self.assertTrue(major["required"])
        self.assertEqual(major["type"], "multi_value_single_select")
        self.assertEqual(len(major["options"]), 52)
        self.assertIn("Computer Science", major["options"])
        # « Communication Systems » (profil) n'est pas une option : à choisir par Ben.
        self.assertEqual(
            (major["value"], major["kind"], major["flag"]), ("", "unknown", "a_remplir")
        )
        self.assertTrue(f[TIMELINES]["required"])
        self.assertEqual(f[TIMELINES]["flag"], "a_remplir")
        self.assertEqual(f[YEAR]["type"], "multi_value_single_select")
        self.assertEqual(f[YEAR]["value"], "2028")
        self.assertFalse(f["question_38385317002"]["required"])  # Secondary Major

    def test_a_required_question_missing_from_the_dossier_is_added(self) -> None:
        f, _ = self.corrected(self.dossier)
        month = f[MONTH]
        self.assertTrue(month["required"])
        self.assertEqual(month["field_name"], "ft_employment_start_month")
        self.assertEqual(month["options"][:2], ["January", "February"])
        self.assertEqual(
            (month["value"], month["kind"], month["flag"]), ("", "unknown", "a_remplir")
        )
        self.assertIn("full time employment", month["label"])
        self.assertEqual(status_for({"fields": list(f.values())}), "drafted")

    def test_a_question_absent_from_the_page_leaves_the_dossier(self) -> None:
        f, unplaced = self.corrected(self.dossier)
        self.assertNotIn(LANGUAGES, f)
        self.assertEqual(unplaced, [])  # valeur du profil, pas de Ben : rien à garder
        self.assertIn("first_name", f)  # requis, trouvé

    def test_ben_values_are_never_lost(self) -> None:
        dossier = copy.deepcopy(self.dossier)
        for x in dossier["fields"]:
            if x["key"] == MAJOR:
                x.update(value="Communication Systems", edited=True)
            elif x["key"] == LANGUAGES:
                x.update(value=["French"], edited=True)
        f, unplaced = self.corrected(dossier)
        self.assertEqual((f[MAJOR]["value"], f[MAJOR]["edited"]), ("Communication Systems", True))
        self.assertTrue(f[MAJOR]["required"])
        self.assertEqual([(u["key"], u["value"]) for u in unplaced], [(LANGUAGES, ["French"])])

    def test_with_ben_answers_the_next_essai_is_clean(self) -> None:
        from apply_runner import check_form

        f, _ = self.corrected(self.dossier)
        for key, value in ((MAJOR, "Computer Science"), (TIMELINES, "No"), (MONTH, "January")):
            f[key].update(value=value, kind="choice", flag=None, edited=True)
        dossier = {**self.dossier, "fields": list(f.values())}
        self.page.goto(PAGE)
        filler = self.fill(dossier)
        report, _ = check_form(self.page, dossier["fields"], filler, captcha=False)
        self.assertEqual(report["gaps"], [], report["fields"])
        self.assertTrue(report["ok"], report["fields"])
        self.assertEqual(self.page.locator("#ft_employment_start_month").input_value(), "January")
        self.assertEqual(self.page.locator("input[name='major']").input_value(), "Computer Science")

    def test_replanning_keeps_the_page_corrections_and_ben_answers(self) -> None:
        page = self.survey_of(self.dossier)
        fields, _ = apply_survey(self.dossier["fields"], page, PROFILE)
        for x in fields:
            if x["key"] == MONTH:
                x.update(value="January", kind="choice", flag=None, edited=True)
        previous = {**self.dossier, "fields": fields, "page": page}
        again = Planner(PROFILE, {}).build(
            SCHEMA, token="janestreet", job_id="8589868002", previous=previous
        )
        f = {x["key"]: x for x in again["fields"]}
        self.assertEqual((f[MONTH]["value"], f[MONTH]["edited"]), ("January", True))
        self.assertTrue(f[MAJOR]["required"])
        self.assertNotIn(LANGUAGES, f)
        self.assertEqual(again["page"], page)


class SaveTests(PageTests):
    """L'essai écrit le dossier corrigé en base sans rien perdre : copie d'avant dans
    `dossier_previous`, validation à refaire, étape au parcours."""

    def run_essai(self, status: str = "approved") -> tuple[FakeDb, dict]:
        from apply_runner import check_form, save_report

        approved = {**self.dossier, "hash": dossier_hash(self.dossier)}
        row = {
            "id": "app-1",
            "apply_status": status,
            "dossier": approved,
            "dossier_hash": approved["hash"],
            "approved_at": "2026-10-01T18:00:00+00:00" if status == "approved" else None,
        }
        db = FakeDb({"application": [row]})
        filler = self.fill(approved)
        report, survey = check_form(self.page, approved["fields"], filler, captcha=False)
        page = page_survey(survey, gh_id="8589868002", url=PAGE)
        save_report(db, dict(row), report, page=page, profile=PROFILE, apply_error=None)
        return db, approved

    def test_the_corrected_dossier_is_written_and_must_be_validated_again(self) -> None:
        db, before = self.run_essai()
        row = db.store["application"][0]
        f = {x["key"]: x for x in row["dossier"]["fields"]}
        self.assertTrue(f[MAJOR]["required"])
        self.assertIn(MONTH, f)
        self.assertNotIn(LANGUAGES, f)
        self.assertEqual(row["apply_status"], "drafted")
        self.assertIsNone(row["approved_at"])
        self.assertEqual(row["dossier_hash"], dossier_hash(row["dossier"]))
        self.assertEqual(row["dossier"]["hash"], row["dossier_hash"])
        self.assertEqual(row["dossier_previous"]["dossier"]["fields"], before["fields"])
        self.assertEqual(row["dossier_previous"]["apply_status"], "approved")
        self.assertIn("page", row["dossier"])
        # Le rapport ne parle que des champs du dossier corrigé.
        self.assertLessEqual(set(row["dossier"]["runner"]["fields"]), set(f))
        self.assertIn(MONTH, row["dossier"]["runner"]["gaps"])
        steps = [e["step"] for e in db.store.get("application_event", [])]
        self.assertEqual(steps, ["prep_drafted"])

    def test_a_second_essai_does_not_forget_what_the_page_lacks(self) -> None:
        # Le 2e essai relève un dossier déjà corrigé (sans « Languages Spoken ») : s'il
        # oubliait que la page n'a pas cette question, la re-préparation suivante, qui repart
        # de l'API, la remettrait dans le dossier (vu sur Jane Street le 05/10).
        from apply_runner import check_form, fill_form, save_report

        db, _ = self.run_essai()
        row = db.store["application"][0]
        self.page.goto(PAGE)
        fields = row["dossier"]["fields"]
        filler = fill_form(self.page, fields, PROFILE, log=quiet)
        report, survey = check_form(self.page, fields, filler, captcha=False)
        page = page_survey(survey, gh_id="8589868002", url=PAGE)
        self.assertNotIn(LANGUAGES, page["fields"])  # le 2e relevé ne la voit plus
        save_report(db, dict(row), report, page=page, profile=PROFILE, apply_error=None)
        kept = db.store["application"][0]["dossier"]
        self.assertIn(LANGUAGES, kept["page"]["fields"])
        self.assertIsNone(kept["page"]["fields"][LANGUAGES])
        again = Planner(PROFILE, {}).build(
            SCHEMA, token="janestreet", job_id="8589868002", previous=kept
        )
        self.assertNotIn(LANGUAGES, {f["key"] for f in again["fields"]})
        self.assertIn(MONTH, {f["key"] for f in again["fields"]})

    def test_no_sensitive_answer_in_what_is_written(self) -> None:
        db, _ = self.run_essai()
        row = db.store["application"][0]
        page = json.dumps(row["dossier"]["page"])
        runner = json.dumps(row["dossier"]["runner"])
        self.assertNotIn('"value"', page)
        self.assertEqual(row["dossier"]["runner"]["fields"][VISA], {"status": "filled"})
        self.assertNotIn(PHONE, runner)


class StillApprovedTests(unittest.TestCase):
    def test_a_question_that_becomes_required_and_is_empty_undoes_the_validation(self) -> None:
        from apply_plan import replan_payload

        before = jane_street_dossier()
        before["hash"] = dossier_hash(before)
        after = copy.deepcopy(before)
        next(f for f in after["fields"] if f["key"] == TIMELINES)["required"] = True
        after["hash"] = dossier_hash(after)
        self.assertEqual(after["hash"], before["hash"])  # les valeurs n'ont pas bougé
        row = {
            "apply_status": "approved",
            "dossier": before,
            "dossier_hash": before["hash"],
            "approved_at": "2026-10-01T18:00:00+00:00",
        }
        payload = replan_payload(after, row)
        self.assertEqual(payload["apply_status"], "drafted")
        self.assertIsNone(payload["approved_at"])


if __name__ == "__main__":
    unittest.main()
