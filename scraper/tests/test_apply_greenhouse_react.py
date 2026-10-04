"""« Candidater » — le formulaire React standard de Greenhouse (embed « job-boards »).

L'exécuteur n'avait été éprouvé que sur le formulaire maison de Jane Street. Celui de
Greenhouse (Pinterest et la plupart des boards) n'a ni <select> ni bouton radio : chaque
liste est un react-select (champ de saisie `role=combobox`, options rendues à l'ouverture,
valeur affichée dans .select__single-value). Taper la valeur puis Entrée choisit la
PREMIÈRE option qui la contient (« Kansas » → « Arkansas ») ; la valeur n'est jamais dans
`input.value`, donc le contrôle lisait du vide partout.

Fixture : le formulaire réel de Pinterest 7838577 relevé le 05/10
(tests/fixtures/greenhouse_react_pinterest_7838577.html) et son schéma API.
"""

from __future__ import annotations

import copy
import json
import tempfile
import unittest
from pathlib import Path

from apply.planner import Planner, apply_survey, page_survey
from tests.test_apply_pinterest import BANK, PROFILE, SCHEMAS, SUPPORT

FIXTURES = Path(__file__).parent / "fixtures"
PAGE = (FIXTURES / "greenhouse_react_pinterest_7838577.html").as_uri()
CV = Path(tempfile.gettempdir()) / "kairo-test-cv.pdf"
PROFILE = {**PROFILE, "documents": {"cv_general": str(CV)}}
STATE, TYPE, OFFICE, START, AUTH, SPONSOR, SUPPORT_Q, RACE, CONSENT = (
    "question_65859384",
    "question_65859390",
    "question_65859392",
    "question_68822057",
    "question_66419505",
    "question_66419472",
    "question_66419499",
    "demographic_29784",
    "page:gdpr_demographic_data_consent_given",
)


def setUpModule() -> None:
    CV.write_bytes(b"%PDF-1.4\n%%EOF\n")


def quiet(_msg: str) -> None:
    pass


def dossier(**answers) -> dict:
    """Le dossier du planificateur, avec ce que Ben choisit lui-même dans la fiche."""
    d = Planner(PROFILE, BANK).build(SCHEMAS["7838577"], token="pinterest", job_id="7838577")
    mine = {TYPE: "Backend", OFFICE: "Remote", START: "Yes", **answers}
    for f in d["fields"]:
        if f["key"] in mine:
            f.update(value=mine[f["key"]], kind="choice", flag=None, edited=True)
    return d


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

    def tearDown(self) -> None:
        self.page.close()

    def fill(self, d: dict, country: str = "US"):
        from apply_runner import fill_form

        return fill_form(self.page, d["fields"], PROFILE, country=country, log=quiet)

    def check(self, d: dict, country: str = "US"):
        from apply_runner import check_form

        filler = self.fill(d, country)
        return check_form(self.page, d["fields"], filler, captcha=False)

    def shown(self, control_id: str) -> str:
        """Ce que la liste affiche comme valeur choisie (vide : rien de choisi)."""
        return self.page.locator(f"[id='{control_id}']").evaluate(
            """el => { const c = el.closest('.select__control');
                       const chips = [...c.querySelectorAll('.select__multi-value__label')];
                       const one = c.querySelector('.select__single-value');
                       return chips.length ? chips.map(x => x.innerText).join(' | ')
                                           : (one ? one.innerText : ''); }"""
        )


class ListTests(PageTests):
    def test_the_exact_option_not_the_first_that_contains_it(self) -> None:
        filler = self.fill(dossier(**{STATE: "Kansas"}))
        self.assertEqual(self.shown(STATE), "Kansas")  # pas « Arkansas »
        self.assertEqual(filler.report[STATE]["status"], "filled")

    def test_answers_of_the_dossier_are_what_the_page_shows(self) -> None:
        self.fill(dossier())
        self.assertEqual(self.shown(STATE), "N/A - I do not reside in the above states")
        self.assertEqual(self.shown(AUTH), "No")
        self.assertEqual(self.shown(SPONSOR), "Yes")
        self.assertEqual(self.shown(TYPE), "Backend")
        self.assertEqual(self.shown("question_65859388"), "Bachelor's")
        self.assertEqual(self.shown("29783"), "I don't wish to answer")  # Gender
        self.assertEqual(self.shown("29784"), "I don't wish to answer")  # Race (liste multiple)
        self.assertEqual(self.page.locator("#first_name").input_value(), "Test")

    def test_a_value_that_is_not_an_option_chooses_nothing(self) -> None:
        d = dossier(**{TYPE: "Embedded"})
        filler = self.fill(d)
        self.assertEqual(self.shown(TYPE), "")
        entry = filler.report[TYPE]
        self.assertEqual(entry["status"], "no_option")
        self.assertIn("Backend", entry["options"])
        self.assertEqual(self.shown(OFFICE), "Remote")  # la liste suivante reste utilisable


class PhoneAndCityTests(PageTests):
    def test_phone_country_then_national_number(self) -> None:
        filler = self.fill(dossier())
        self.assertEqual(self.shown("country"), "+33")
        self.assertEqual(self.page.locator("#phone").input_value(), "7 00 00 00 00")
        self.assertEqual(filler.report["phone"]["status"], "filled")

    def test_the_city_is_picked_among_the_suggestions(self) -> None:
        filler = self.fill(dossier())
        self.assertEqual(self.shown("candidate-location"), "Lausanne, Vaud, Switzerland")
        self.assertEqual(filler.report["location"]["chosen"], "Lausanne, Vaud, Switzerland")

    def test_an_ambiguous_city_is_never_guessed(self) -> None:
        d = dossier()
        next(f for f in d["fields"] if f["key"] == "location")["value"] = "Springfield"
        filler = self.fill(d)
        self.assertEqual(self.shown("candidate-location"), "")
        self.assertEqual(filler.report["location"]["status"], "no_option")


class SensitiveTextTests(PageTests):
    def test_the_support_text_is_typed_from_the_local_profile_only(self) -> None:
        d = dossier()
        report, survey = self.check(d)
        typed = self.page.locator(f"#{SUPPORT_Q}").input_value()
        self.assertEqual(typed, SUPPORT)
        self.assertEqual(report["fields"][SUPPORT_Q], {"status": "filled"})
        page = page_survey(survey, gh_id="7838577", url=PAGE)
        self.assertNotIn(SUPPORT, json.dumps([d, report, page]))

    def test_nothing_is_typed_where_no_sponsorship_is_needed(self) -> None:
        d = dossier()
        # Le même formulaire pour un poste en Suisse : le planificateur marque la question
        # « sans objet » (aucun sponsoring requis d'après le profil).
        next(f for f in d["fields"] if f["key"] == SUPPORT_Q).update(
            flag="optionnel", answered=False
        )
        filler = self.fill(d, country="CH")
        self.assertEqual(self.page.locator(f"#{SUPPORT_Q}").input_value(), "")
        self.assertEqual(filler.missing, [])
        self.assertNotIn(SUPPORT_Q, filler.report)


class CheckTests(PageTests):
    def test_the_only_gap_left_is_the_consent_ben_must_tick_himself(self) -> None:
        report, _ = self.check(dossier())
        self.assertEqual(report["gaps"], [CONSENT], report["fields"])
        self.assertEqual(report["fields"][CONSENT]["status"], "required_empty")
        self.assertFalse(self.page.locator("#gdpr_demographic_data_consent_given_1").is_checked())

    def test_a_required_list_left_empty_is_a_gap(self) -> None:
        d = dossier()
        next(f for f in d["fields"] if f["key"] == TYPE).update(value="", kind="unknown")
        report, _ = self.check(d)
        self.assertIn(TYPE, report["gaps"])
        self.assertEqual(report["fields"][TYPE]["status"], "required_empty")

    def test_the_consent_becomes_a_box_for_ben_in_the_dossier(self) -> None:
        d = dossier()
        _, survey = self.check(d)
        page = page_survey(survey, gh_id="7838577", url=PAGE)
        fields, _ = apply_survey(d["fields"], page, PROFILE)
        by_key = {f["key"]: f for f in fields}
        consent = by_key[CONSENT]
        self.assertEqual(
            (consent["kind"], consent["flag"], consent["required"]),
            ("attestation", "attestation", True),
        )
        self.assertIsNot(consent["value"], True)
        self.assertIn("I consent to Pinterest collecting", consent["label"])
        # Les options connues par l'API ne sont pas effacées par une liste dont la page ne
        # montre les options qu'à l'ouverture.
        self.assertEqual(
            by_key[TYPE]["options"], ["Mobile", "Security", "Backend", "Full Stack", "Web"]
        )
        self.assertEqual(by_key[TYPE]["type"], "multi_value_single_select")
        self.assertEqual(by_key[RACE]["type"], "multi_value_multi_select")

    def test_once_ben_ticked_the_consent_the_essai_is_clean(self) -> None:
        d = dossier()
        _, survey = self.check(d)
        page = page_survey(survey, gh_id="7838577", url=PAGE)
        fields, _ = apply_survey(d["fields"], page, PROFILE)
        for f in fields:
            if f["key"] == CONSENT:
                f.update(value=True, edited=True)
        d2 = {**copy.deepcopy(d), "fields": fields}
        self.page.goto(PAGE)
        report, _ = self.check(d2)
        self.assertEqual(report["gaps"], [], report["fields"])
        self.assertTrue(report["ok"], report["fields"])
        self.assertTrue(self.page.locator("#gdpr_demographic_data_consent_given_1").is_checked())


if __name__ == "__main__":
    unittest.main()
